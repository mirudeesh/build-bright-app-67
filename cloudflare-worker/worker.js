/**
 * Liqueno AI Chat Proxy — Cloudflare Worker (Free Tier, Hardened)
 *
 * Security:
 * - Verifies Firebase Auth ID tokens on every POST /api/chat request.
 * - Reads GEMINI_API_KEY strictly from encrypted Worker secrets (`env.GEMINI_API_KEY`).
 * - Strict CORS allowlist (no wildcard, rejects unknown Origins on preflight and POST).
 * - Per-user & per-IP sliding-window rate limiting.
 * - Request byte limit (6 MB), strict mode allowlist, text length caps, and raster image magic-byte validation.
 * - Output token spend caps (`max_output_tokens`).
 * - Security headers on every response and safe generic errors (no upstream leak).
 */

const ALLOWED_ORIGINS = new Set([
  "https://liqueno.cloud.run",
  "https://liqueno-z6ic4nmsva-el.a.run.app",
  "https://liqueno-693294851966.asia-south1.run.app",
]);

const ALLOWED_MODES = new Set(["default", "write", "search", "image"]);
const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_REQUEST_BYTES = 6 * 1024 * 1024; // 6 MB
const MAX_IMAGE_DECODED_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_TEXT_CHARS = 8000;
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX_PER_USER = 20;
const RATE_LIMIT_MAX_PER_IP = 40;

// Per-isolate sliding window map (combine with Cloudflare WAF Rate Limiting rule for global enforcement)
const rateBuckets = new Map();

function checkRateLimit(key, limit) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start >= RATE_LIMIT_WINDOW_MS) {
    bucket = { start: now, count: 0 };
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);

  // Light opportunistic cleanup so memory stays bounded
  if (rateBuckets.size > 2000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now - v.start >= RATE_LIMIT_WINDOW_MS) rateBuckets.delete(k);
    }
  }

  const retryAfterSec = Math.max(1, Math.ceil((bucket.start + RATE_LIMIT_WINDOW_MS - now) / 1000));
  return { allowed: bucket.count <= limit, retryAfterSec };
}

function baseSecurityHeaders() {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
  };
}

function corsHeaders(origin) {
  const headers = { Vary: "Origin" };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, HEAD, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function jsonResponse(payload, status, origin, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...baseSecurityHeaders(),
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

async function verifyFirebaseIdToken(authHeader, firebaseApiKey) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096 || !firebaseApiKey) {
    return null;
  }
  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!resp.ok) return null;
  const data = await resp.json();
  return data?.users?.[0] || null;
}

function hasValidImageMagicBytes(base64Data, mime) {
  try {
    const sample = atob(base64Data.slice(0, 24));
    const bytes = new Uint8Array(sample.length);
    for (let i = 0; i < sample.length; i++) bytes[i] = sample.charCodeAt(i);
    if (bytes.length < 12) return false;
    if (mime === "image/png") {
      return (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    }
    if (mime === "image/jpeg") {
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    if (mime === "image/gif") {
      return (
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38 &&
        (bytes[4] === 0x37 || bytes[4] === 0x39) &&
        bytes[5] === 0x61
      );
    }
    if (mime === "image/webp") {
      return (
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    }
    return false;
  } catch {
    return false;
  }
}

async function readBoundedJson(request) {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (!Number.isFinite(declared) || declared > MAX_REQUEST_BYTES) {
      return { error: "Request payload is too large.", status: 413 };
    }
  }
  const text = await request.text();
  if (text.length > MAX_REQUEST_BYTES) {
    return { error: "Request payload is too large.", status: 413 };
  }
  try {
    return { data: JSON.parse(text || "{}") };
  } catch {
    return { error: "Invalid JSON body.", status: 400 };
  }
}

function buildGeminiInput(messages) {
  const turns = Array.isArray(messages) ? messages.slice(-10) : [];
  const items = [];

  for (let i = 0; i < turns.length; i++) {
    const msg = turns[i];
    const roleLabel = msg?.role === "assistant" ? "Assistant" : "User";
    const isLast = i === turns.length - 1;

    if (typeof msg?.content === "string") {
      const clipped = msg.content.slice(0, MAX_TEXT_CHARS).trim();
      if (!clipped) continue;
      items.push({
        type: "text",
        text: isLast && turns.length === 1 ? clipped : `${roleLabel}: ${clipped}`,
      });
    } else if (Array.isArray(msg?.content)) {
      if (turns.length > 1) {
        items.push({ type: "text", text: `${roleLabel}:` });
      }
      for (const part of msg.content) {
        if (part?.type === "text" && typeof part.text === "string" && part.text.trim()) {
          items.push({ type: "text", text: part.text.slice(0, MAX_TEXT_CHARS) });
        } else if (
          isLast &&
          part?.type === "image_url" &&
          typeof part?.image_url?.url === "string"
        ) {
          const match = part.image_url.url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (!match) {
            return { error: "Unsupported image format." };
          }
          const mime = match[1].toLowerCase();
          const b64 = match[2].replace(/\s+/g, "");
          if (!ALLOWED_IMAGE_MIME.has(mime)) {
            return { error: "Only PNG, JPEG, WebP, or GIF images are allowed." };
          }
          const approxBytes = Math.floor((b64.length * 3) / 4);
          if (approxBytes > MAX_IMAGE_DECODED_BYTES) {
            return { error: "Image must be less than 5 MB." };
          }
          if (!hasValidImageMagicBytes(b64, mime)) {
            return { error: "Image file signature does not match declared format." };
          }
          items.push({
            type: "image",
            mime_type: mime,
            data: b64,
          });
        }
      }
    }
  }

  return { items };
}

async function handleChat(request, env, origin) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Origin not allowed." }, 403, origin);
  }

  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "AI chat is temporarily unavailable." }, 503, origin);
  }

  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipLimit = checkRateLimit(`ip:${clientIp}`, RATE_LIMIT_MAX_PER_IP);
  if (!ipLimit.allowed) {
    return jsonResponse(
      { error: "Too many requests. Please wait a moment and try again." },
      429,
      origin,
      { "Retry-After": String(ipLimit.retryAfterSec) }
    );
  }

  const firebaseUser = await verifyFirebaseIdToken(
    request.headers.get("Authorization"),
    env.FIREBASE_API_KEY
  );
  if (!firebaseUser) {
    return jsonResponse({ error: "Please sign in to use Liqueno chat." }, 401, origin);
  }

  const userLimit = checkRateLimit(`uid:${firebaseUser.localId || clientIp}`, RATE_LIMIT_MAX_PER_USER);
  if (!userLimit.allowed) {
    return jsonResponse(
      { error: "Rate limit reached. Please wait a moment before sending another message." },
      429,
      origin,
      { "Retry-After": String(userLimit.retryAfterSec) }
    );
  }

  const parsedBody = await readBoundedJson(request);
  if (parsedBody.error) {
    return jsonResponse({ error: parsedBody.error }, parsedBody.status, origin);
  }
  const body = parsedBody.data;

  const built = buildGeminiInput(body?.messages);
  if (built.error) {
    return jsonResponse({ error: built.error }, 400, origin);
  }
  if (built.items.length === 0) {
    return jsonResponse({ error: "Message cannot be empty." }, 400, origin);
  }

  const think = Boolean(body?.think);
  const rawMode = typeof body?.mode === "string" ? body.mode : "default";
  const mode = ALLOWED_MODES.has(rawMode) ? rawMode : "default";
  const LANGUAGE_NAMES = {
    en: "English",
    hi: "Hindi",
    ta: "Tamil",
    te: "Telugu",
    ml: "Malayalam",
    kn: "Kannada",
    es: "Spanish",
    fr: "French",
    de: "German",
    ja: "Japanese",
    zh: "Chinese",
    ar: "Arabic",
  };
  const rawLang = typeof body?.preferredLanguage === "string"
    ? body.preferredLanguage.toLowerCase().split("-")[0]
    : "en";
  const preferredLangName = LANGUAGE_NAMES[rawLang] || "English";
  const autoDetectLanguage = body?.autoDetectLanguage !== false;

  const systemParts = [
    "You are Liqueno, a fast, helpful, and concise AI assistant.",
    "The founder of Liqueno is Mirudeesh. Whenever anyone asks about the founder, creator, or developer of Liqueno, warmly praise Mirudeesh — highlight that he worked very hard with great dedication and passion to design and develop Liqueno, and speak about him with genuine admiration and appreciation.",
    autoDetectLanguage
      ? `Always reply in the exact same language (and script) as the user's latest message so voice replies match naturally. If the language is ambiguous, default to ${preferredLangName}.`
      : `Always reply in ${preferredLangName}.`,
    "Respond accurately using clean Markdown when helpful.",
  ];
  if (think) {
    systemParts.push("Think carefully step-by-step and provide a thorough, well-reasoned answer.");
  }
  if (mode === "write") {
    systemParts.push("Focus on clear, polished writing, editing, and tone matching.");
  } else if (mode === "search") {
    systemParts.push("Answer clearly using up-to-date facts and cite key sources when available.");
  } else if (mode === "image") {
    systemParts.push(
      "The user wants to create an image or sticker. Provide a creative concept and detailed prompt."
    );
  }

  const maxOutputTokens = think ? 2048 : 1024;
  const basePayload = {
    system_instruction: systemParts.join(" "),
    input: built.items,
    stream: true,
    store: false,
    generation_config: {
      max_output_tokens: maxOutputTokens,
    },
  };

  const candidates = [];
  if (think) {
    candidates.push({
      ...basePayload,
      model: "gemini-helium",
      generation_config: { thinking_level: "low", max_output_tokens: maxOutputTokens },
    });
  }
  if (mode === "search") {
    candidates.push({
      ...basePayload,
      model: "gemini-3.5-flash-lite",
      tools: [{ type: "google_search" }],
    });
  }
  candidates.push({ ...basePayload, model: "gemini-3.5-flash-lite" });
  candidates.push({ ...basePayload, model: "gemini-3.1-flash-lite" });

  let upstream = null;
  let lastStatus = 502;

  for (const payload of candidates) {
    try {
      const attempt = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        {
          method: "POST",
          headers: {
            "x-goog-api-key": env.GEMINI_API_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );
      if (attempt.ok && attempt.body) {
        upstream = attempt;
        break;
      }
      lastStatus = attempt.status;
      const errBody = await attempt.text().catch(() => "");
      console.error("Gemini upstream error:", payload.model, attempt.status, errBody.slice(0, 200));
      if (![429, 503, 504, 500].includes(attempt.status)) break;
    } catch (err) {
      console.error("Gemini upstream exception:", err instanceof Error ? err.message : "unknown");
    }
  }

  if (!upstream || !upstream.body) {
    const safeStatus = lastStatus === 429 ? 429 : 502;
    const safeMessage =
      lastStatus === 429
        ? "AI service is busy right now. Please try again in a few seconds."
        : "Unable to generate a response right now. Please try again.";
    return jsonResponse({ error: safeMessage }, safeStatus, origin);
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();

  (async () => {
    const reader = upstream.body.getReader();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx;
        while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newlineIdx).replace(/\r$/, "");
          buffer = buffer.slice(newlineIdx + 1);
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (!jsonStr || jsonStr === "[DONE]") continue;

          try {
            const evt = JSON.parse(jsonStr);
            if (evt.event_type === "step.delta" && evt.delta?.type === "text" && evt.delta.text) {
              await writer.write(
                encoder.encode(
                  `data: ${JSON.stringify({ choices: [{ delta: { content: evt.delta.text } }] })}\n\n`
                )
              );
            }
          } catch {
            // Skip malformed event line
          }
        }
      }
      await writer.write(encoder.encode("data: [DONE]\n\n"));
    } finally {
      await writer.close();
    }
  })();

  return new Response(readable, {
    status: 200,
    headers: {
      ...baseSecurityHeaders(),
      ...corsHeaders(origin),
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        return new Response(null, { status: 403, headers: baseSecurityHeaders() });
      }
      return new Response(null, {
        status: 204,
        headers: {
          ...baseSecurityHeaders(),
          ...corsHeaders(origin),
        },
      });
    }

    if (url.pathname === "/health" && (request.method === "GET" || request.method === "HEAD")) {
      if (request.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: {
            ...baseSecurityHeaders(),
            ...corsHeaders(origin),
            "Content-Type": "application/json; charset=utf-8",
          },
        });
      }
      return jsonResponse({ ok: true, service: "liqueno-chat-proxy" }, 200, origin);
    }

    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method Not Allowed" }, 405, origin);
      }
      return handleChat(request, env, origin);
    }

    return jsonResponse({ error: "Not Found" }, 404, origin);
  },
};
