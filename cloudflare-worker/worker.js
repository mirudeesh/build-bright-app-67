/**
 * Liqueno AI Chat & Neural Voice Proxy — Cloudflare Worker (Hardened)
 *
 * Security:
 * - Verifies Firebase Auth ID tokens on every POST /api/chat, /api/tts, and /api/models/test request.
 * - Reads GEMINI_API_KEY, NVIDIA_API_KEY, and ELEVENLABS_API_KEY strictly from encrypted Worker secrets.
 * - Strict CORS allowlist (no wildcard, rejects unknown Origins on preflight and POST).
 * - Per-user & per-IP sliding-window rate limiting.
 * - Request byte limits, strict model/mode/voice allowlists, text length caps, and raster image magic-byte validation.
 * - Output token spend caps (`max_output_tokens` / `max_tokens`).
 * - Security headers on every response and safe generic errors (no upstream leak).
 */

const ALLOWED_ORIGINS = new Set([
  "https://liqueno.cloud.run",
  "https://liqueno-z6ic4nmsva-el.a.run.app",
  "https://liqueno-693294851966.asia-south1.run.app",
]);

const ALLOWED_MODES = new Set(["default", "write", "search", "image", "code"]);
const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_REQUEST_BYTES = 6 * 1024 * 1024; // 6 MB
const MAX_TTS_REQUEST_BYTES = 16 * 1024; // 16 KB
const MAX_IMAGE_DECODED_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_TEXT_CHARS = 8000;
const MAX_TTS_CHARS = 1200;
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX_PER_USER = 20;
const RATE_LIMIT_MAX_PER_IP = 40;
const TTS_RATE_LIMIT_MAX_PER_USER = 30;
const TTS_RATE_LIMIT_MAX_PER_IP = 60;
const IMAGE_RATE_LIMIT_MAX_PER_USER = 10;
const IMAGE_RATE_LIMIT_MAX_PER_IP = 20;
const PROBE_RATE_LIMIT_MAX_PER_USER = 6;
const NVIDIA_TIMEOUT_MS = 18_000;
const IMAGE_TIMEOUT_MS = 45_000;
const PROBE_TIMEOUT_MS = 16_000;
const DEEPSEEK_TIMEOUT_MS = 25_000;

function getDeepSeekTarget(env) {
  if (env.DEEPSEEK_API_KEY) {
    return {
      provider: "deepseek",
      url: "https://api.deepseek.com/chat/completions",
      apiKey: env.DEEPSEEK_API_KEY,
      model: "deepseek-flash",
      headers: {},
    };
  }
  if (env.OPENROUTER_API_KEY) {
    return {
      provider: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: env.OPENROUTER_API_KEY,
      model: "deepseek/deepseek-v4.1-flash-1214",
      headers: {
        "HTTP-Referer": "https://liqueno.cloud.run",
        "X-Title": "Liqueno",
      },
    };
  }
  return null;
}

function classifyProviderStatus(prefix, status) {
  if (status === 401) return `${prefix}_401`;
  if (status === 402) return `${prefix}_402`;
  if (status === 403) return `${prefix}_403`;
  if (status === 404) return `${prefix}_404`;
  if (status === 429) return `${prefix}_429`;
  return `${prefix}_${status || "error"}`;
}

const NVIDIA_MODELS = {
  "nemotron-lightning": {
    id: "nvidia/nemotron-3.5-lightning-30b-a3b",
    supportsVision: false,
    fallbacks: ["qwen4", "nemotron-super"],
  },
  "nemotron-super": {
    id: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    supportsVision: true,
    fallbacks: ["qwen4", "nemotron-lightning"],
  },
  "nemotron-ultra": {
    id: "nvidia/nemotron-3-ultra-550b-a55b",
    supportsVision: false,
    timeoutMs: 10_000,
    fallbacks: ["nemotron-super", "qwen4", "nemotron-lightning"],
  },
  "nemotron-nano": {
    id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    supportsVision: false,
    timeoutMs: 12_000,
    fallbacks: ["nemotron-lightning", "qwen4", "nemotron-super"],
  },
  qwen4: {
    id: "qwen/qwen4-35b-a3b",
    supportsVision: true,
    fallbacks: ["nemotron-super", "nemotron-lightning"],
  },
};

const CODING_REGEX =
  /```|\b(code|coding|program|script|function|class|refactor|debug|traceback|stack\s*trace|syntax\s*error|compile|algorithm|leetcode|regex|sql|query|typescript|javascript|python|java|rust|golang|c\+\+|html|css|react|nextjs|node\.js|express|api\s*endpoint|webhook|dockerfile|docker|kubernetes|schema|unit\s*test|playwright|jest|vitest|fix\s+(this|my)\s+(bug|error|code)|build\s+an?\s+(app|website|api|bot|script|tool))\b/i;

const REASONING_REGEX =
  /\b(prove|proof|derive|solve|equation|calculus|integral|derivative|differential|matrix|probability|statistics|theorem|physics|chemistry|stoichiometry|logic\s*puzzle|riddle|step[\s-]by[\s-]step|reason\s+through|deep\s+analysis|analyze\s+in\s+detail|compare\s+in\s+detail|trade[\s-]?offs?|time\s+complexity|space\s+complexity|big[\s-]?o|system\s+design|architecture)\b/i;

const SEARCH_REGEX =
  /\b(latest|today'?s?|right\s+now|current\s+(price|news|weather|score|time|version)|breaking\s+news|who\s+won|news\s+(about|on)|weather\s+in|stock\s+price)\b/i;

const WRITING_REGEX =
  /\b(write\s+(an?|me)\s+(email|essay|letter|story|poem|blog|post|caption|bio|resume|cover\s+letter|speech|script|paragraph|article)|rewrite|paraphrase|proofread|grammar|summarize|summary|tldr|tl;dr|translate|draft\s+an?\s+(email|message|reply)|polish\s+(this|my))\b/i;

function extractLatestUserText(messages) {
  if (!Array.isArray(messages)) return "";
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role !== "user") continue;
    if (typeof msg.content === "string") return msg.content;
    if (Array.isArray(msg.content)) {
      return msg.content
        .filter((p) => p?.type === "text" && typeof p.text === "string")
        .map((p) => p.text)
        .join("\n");
    }
  }
  return "";
}

function resolveAutoModel(messages, mode, think, hasImage, env) {
  if (mode === "search") return { model: "gemini", route: "auto-gemini-search", useThinking: think };
  if (mode === "image") return { model: "gemini", route: "auto-gemini-image", useThinking: think };

  const latestText = extractLatestUserText(messages);
  const isCoding = mode === "code" || CODING_REGEX.test(latestText);
  const isReasoning = think || REASONING_REGEX.test(latestText);
  const isSearch = SEARCH_REGEX.test(latestText);
  const isWriting = mode === "write" || WRITING_REGEX.test(latestText);

  if (isCoding || isReasoning) {
    if (getDeepSeekTarget(env)) {
      return {
        model: "deepseek",
        route: isReasoning ? "auto-deepseek-reasoning" : "auto-deepseek-code",
        useThinking: think || isReasoning,
      };
    }
    if (env.NVIDIA_API_KEY) {
      return { model: "qwen4", route: "auto-qwen4-fallback", useThinking: think || isReasoning };
    }
    return { model: "gemini", route: "auto-gemini", useThinking: think || isReasoning };
  }

  if (isSearch && env.GEMINI_API_KEY) {
    return { model: "gemini", route: "auto-gemini-search", useThinking: false };
  }

  if (isWriting && env.GEMINI_API_KEY) {
    return { model: "gemini", route: "auto-gemini-write", useThinking: false };
  }

  if (hasImage && env.GEMINI_API_KEY) {
    return { model: "gemini", route: "auto-gemini-vision", useThinking: false };
  }

  if (env.NVIDIA_API_KEY) {
    return { model: "qwen4", route: "auto-qwen4-fast", useThinking: false };
  }
  return { model: "gemini", route: "auto-gemini", useThinking: think };
}

const VOICE_PROFILES = {
  rachel: {
    geminiVoice: "Kore",
    style: "calm, warm, natural studio narrator, conversational and clear",
    elevenLabsId: "21m00Tcm4TlvDq8ikWAM",
  },
  adam: {
    geminiVoice: "Charon",
    style: "deep, resonant, composed, cinematic male narrator",
    elevenLabsId: "pNInz6obpgDQGcFmaJgB",
  },
  bella: {
    geminiVoice: "Aoede",
    style: "soft, warm, expressive, friendly storyteller",
    elevenLabsId: "EXAVITQu4vr4xnSDxMaL",
  },
  josh: {
    geminiVoice: "Puck",
    style: "crisp, confident, upbeat, conversational young male",
    elevenLabsId: "TxGEqnHWrfWFTfGW9XjX",
  },
  nova: {
    geminiVoice: "Leda",
    style: "warm, natural, friendly, conversational assistant",
    elevenLabsId: "21m00Tcm4TlvDq8ikWAM",
  },
  orion: {
    geminiVoice: "Orus",
    style: "deep, calm, poised British-accented male",
    elevenLabsId: "onwK4e9ZLuTAKqWW03F9",
  },
  aria: {
    geminiVoice: "Zephyr",
    style: "bright, lively, expressive female assistant",
    elevenLabsId: "MF3mGyEYCl7XYWbV9V6O",
  },
  atlas: {
    geminiVoice: "Fenrir",
    style: "clear, steady, articulate, trustworthy male",
    elevenLabsId: "ErXwobaYiN019PkySvjV",
  },
  kavya: {
    geminiVoice: "Sulafat",
    style: "warm, friendly, natural Indian English female",
    elevenLabsId: "21m00Tcm4TlvDq8ikWAM",
  },
  sage: {
    geminiVoice: "Gacrux",
    style: "thoughtful, gentle, measured, calm narrator",
    elevenLabsId: "Xb7hH8MSUJpSbSDYk0k2",
  },
};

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

const rateBuckets = new Map();

function checkRateLimit(key, limit) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start >= RATE_LIMIT_WINDOW_MS) {
    bucket = { start: now, count: 0 };
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);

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
    headers["Access-Control-Expose-Headers"] =
      "X-TTS-Provider, X-Liqueno-Model, X-Liqueno-Route, X-Liqueno-Fallback, X-Liqueno-Fallback-Code";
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

function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function classifyNvidiaStatus(status) {
  if (status === 404) return "nvidia_404";
  if (status === 401) return "nvidia_401";
  if (status === 403) return "nvidia_403";
  if (status === 429) return "nvidia_429";
  if (status === 408 || status === 504) return "nvidia_timeout";
  return `nvidia_${status || "error"}`;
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

async function readBoundedJson(request, maxBytes = MAX_REQUEST_BYTES) {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (!Number.isFinite(declared) || declared > maxBytes) {
      return { error: "Request payload is too large.", status: 413 };
    }
  }
  const text = await request.text();
  if (text.length > maxBytes) {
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
  let hasImage = false;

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
          hasImage = true;
          items.push({
            type: "image",
            mime_type: mime,
            data: b64,
          });
        }
      }
    }
  }

  return { items, hasImage };
}

function buildOpenAiMessages(systemPrompt, messages, allowVision) {
  const turns = Array.isArray(messages) ? messages.slice(-10) : [];
  const out = [{ role: "system", content: systemPrompt }];

  for (let i = 0; i < turns.length; i++) {
    const msg = turns[i];
    const role = msg?.role === "assistant" ? "assistant" : "user";
    const isLast = i === turns.length - 1;

    if (typeof msg?.content === "string") {
      const clipped = msg.content.slice(0, MAX_TEXT_CHARS).trim();
      if (clipped) out.push({ role, content: clipped });
    } else if (Array.isArray(msg?.content)) {
      if (allowVision && isLast && role === "user") {
        const parts = [];
        for (const part of msg.content) {
          if (part?.type === "text" && typeof part.text === "string" && part.text.trim()) {
            parts.push({ type: "text", text: part.text.slice(0, MAX_TEXT_CHARS) });
          } else if (part?.type === "image_url" && typeof part?.image_url?.url === "string") {
            parts.push({ type: "image_url", image_url: { url: part.image_url.url } });
          }
        }
        if (parts.length > 0) out.push({ role, content: parts });
      } else {
        const textOnly = msg.content
          .filter((p) => p?.type === "text" && typeof p.text === "string")
          .map((p) => p.text.slice(0, MAX_TEXT_CHARS))
          .join("\n")
          .trim();
        if (textOnly) out.push({ role, content: textOnly });
      }
    }
  }
  return out;
}

function streamOpenAiSse(upstream, origin, extraHeaders = {}) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();

  (async () => {
    const reader = upstream.body.getReader();
    let buffer = "";
    let emittedContent = false;
    let reasoningFallback = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx;
        while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newlineIdx).replace(/\r$/, "");
          buffer = buffer.slice(newlineIdx + 1);
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === "[DONE]") continue;

          try {
            const evt = JSON.parse(jsonStr);
            const deltaObj = evt?.choices?.[0]?.delta;
            const delta = deltaObj?.content ?? evt?.choices?.[0]?.message?.content;
            if (typeof delta === "string" && delta) {
              emittedContent = true;
              await writer.write(
                encoder.encode(
                  `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`
                )
              );
            } else if (
              !emittedContent &&
              typeof deltaObj?.reasoning_content === "string" &&
              reasoningFallback.length < 4000
            ) {
              reasoningFallback += deltaObj.reasoning_content;
            }
          } catch {
            // Skip malformed event line
          }
        }
      }
      // If a reasoning model hit max_tokens before writing delta.content, surface its text instead of a blank reply
      if (!emittedContent && reasoningFallback.trim()) {
        await writer.write(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: reasoningFallback.trim() } }] })}\n\n`
          )
        );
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
      ...extraHeaders,
    },
  });
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function handleModelTest(request, env, origin) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Origin not allowed." }, 403, origin);
  }

  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const firebaseUser = await verifyFirebaseIdToken(
    request.headers.get("Authorization"),
    env.FIREBASE_API_KEY
  );
  if (!firebaseUser) {
    return jsonResponse({ error: "Please sign in to test models." }, 401, origin);
  }

  const probeLimit = checkRateLimit(
    `probe:${firebaseUser.localId || clientIp}`,
    PROBE_RATE_LIMIT_MAX_PER_USER
  );
  if (!probeLimit.allowed) {
    return jsonResponse(
      { error: "Please wait a moment before testing models again." },
      429,
      origin,
      { "Retry-After": String(probeLimit.retryAfterSec) }
    );
  }

  const probeGemini = async () => {
    const start = Date.now();
    if (!env.GEMINI_API_KEY) {
      return { id: "gemini", ok: false, status: 503, code: "missing_key", latencyMs: 0 };
    }
    try {
      const resp = await fetchWithTimeout(
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        {
          method: "POST",
          headers: {
            "x-goog-api-key": env.GEMINI_API_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "gemini-3.5-flash-lite",
            input: [{ type: "text", text: "OK" }],
            stream: false,
            store: false,
            generation_config: { max_output_tokens: 8 },
          }),
        },
        PROBE_TIMEOUT_MS
      );
      return {
        id: "gemini",
        ok: resp.ok,
        status: resp.status,
        code: resp.ok ? "ok" : `gemini_${resp.status}`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      const isAbort = err && typeof err === "object" && err.name === "AbortError";
      return {
        id: "gemini",
        ok: false,
        status: isAbort ? 504 : 502,
        code: isAbort ? "timeout" : "network_error",
        latencyMs: Date.now() - start,
      };
    }
  };

  const probeNvidia = async (key) => {
    const start = Date.now();
    const spec = NVIDIA_MODELS[key];
    if (!env.NVIDIA_API_KEY) {
      return { id: key, ok: false, status: 503, code: "nvidia_missing_key", latencyMs: 0 };
    }
    const callOnce = async (includeTemplateKwargs) => {
      const payload = {
        model: spec.id,
        messages: [{ role: "user", content: "Reply OK" }],
        stream: false,
        max_tokens: 64,
        temperature: 0.2,
        ...(includeTemplateKwargs ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      };
      return fetchWithTimeout(
        "https://integrate.api.nvidia.com/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.NVIDIA_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
        PROBE_TIMEOUT_MS
      );
    };
    try {
      let resp = await callOnce(true);
      if (resp.status === 400) {
        await resp.text().catch(() => "");
        resp = await callOnce(false);
      }
      if (!resp.ok) {
        await resp.text().catch(() => "");
        return {
          id: key,
          ok: false,
          status: resp.status,
          code: classifyNvidiaStatus(resp.status),
          latencyMs: Date.now() - start,
        };
      }
      const data = await resp.json().catch(() => null);
      const text =
        data?.choices?.[0]?.message?.content ||
        data?.choices?.[0]?.message?.reasoning_content ||
        "";
      return {
        id: key,
        ok: Boolean(String(text).trim()),
        status: resp.status,
        code: String(text).trim() ? "ok" : "nvidia_empty",
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      const isAbort = err && typeof err === "object" && err.name === "AbortError";
      return {
        id: key,
        ok: false,
        status: isAbort ? 504 : 502,
        code: isAbort ? "nvidia_timeout" : "nvidia_network_error",
        latencyMs: Date.now() - start,
      };
    }
  };

  const probeDeepSeek = async () => {
    const start = Date.now();
    const target = getDeepSeekTarget(env);
    if (!target) {
      return { id: "deepseek", ok: false, status: 503, code: "deepseek_missing_key", latencyMs: 0 };
    }
    try {
      const payload = {
        model: target.model,
        messages: [{ role: "user", content: "Reply OK" }],
        stream: false,
        max_tokens: 16,
        ...(target.provider === "deepseek"
          ? { thinking: { type: "disabled" } }
          : { reasoning: { effort: "none" } }),
      };
      const resp = await fetchWithTimeout(
        target.url,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${target.apiKey}`,
            "Content-Type": "application/json",
            ...target.headers,
          },
          body: JSON.stringify(payload),
        },
        PROBE_TIMEOUT_MS
      );
      if (!resp.ok) {
        await resp.text().catch(() => "");
        return {
          id: "deepseek",
          ok: false,
          status: resp.status,
          code: classifyProviderStatus(target.provider, resp.status),
          latencyMs: Date.now() - start,
        };
      }
      const data = await resp.json().catch(() => null);
      const text =
        data?.choices?.[0]?.message?.content ||
        data?.choices?.[0]?.message?.reasoning_content ||
        "";
      return {
        id: "deepseek",
        ok: Boolean(text),
        status: resp.status,
        code: text ? "ok" : `${target.provider}_empty`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      const isAbort = err && typeof err === "object" && err.name === "AbortError";
      return {
        id: "deepseek",
        ok: false,
        status: isAbort ? 504 : 502,
        code: isAbort ? `${target.provider}_timeout` : `${target.provider}_network_error`,
        latencyMs: Date.now() - start,
      };
    }
  };

  // Run NVIDIA probes in two small waves to avoid triggering free-tier concurrency throttling
  const wave1 = await Promise.all([
    probeGemini(),
    probeDeepSeek(),
    probeNvidia("qwen4"),
    probeNvidia("nemotron-lightning"),
    probeNvidia("nemotron-super"),
  ]);
  const wave2 = await Promise.all([
    probeNvidia("nemotron-ultra"),
    probeNvidia("nemotron-nano"),
  ]);
  const results = [...wave1, ...wave2];

  return jsonResponse({ ok: true, results }, 200, origin);
}

async function handleChat(request, env, origin) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Origin not allowed." }, 403, origin);
  }

  if (!env.GEMINI_API_KEY && !env.NVIDIA_API_KEY && !getDeepSeekTarget(env)) {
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

  const rawThink = Boolean(body?.think);
  const rawMode = typeof body?.mode === "string" ? body.mode : "default";
  const mode = ALLOWED_MODES.has(rawMode) ? rawMode : "default";
  const requestedModel = typeof body?.model === "string" ? body.model : "auto";
  const autoDecision =
    requestedModel === "auto"
      ? resolveAutoModel(body?.messages, mode, rawThink, built.hasImage, env)
      : { model: requestedModel, route: requestedModel, useThinking: rawThink };
  let effectiveModel = autoDecision.model;
  const routeTag = autoDecision.route;
  const think = autoDecision.useThinking;
  const rawLang =
    typeof body?.preferredLanguage === "string"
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
  if (built.hasImage) {
    systemParts.push(
      "The user attached an image. First answer their request clearly. Then ALWAYS add a section titled '### Detailed Image Prompt' containing a rich, vivid, copy-ready prompt (subject, pose/expression, setting, lighting, color palette, camera/lens/composition, textures, art style, mood, aspect ratio) inside a fenced ```prompt code block so the user can copy it or tap Make it to recreate or edit the image."
    );
  }
  if (mode === "code") {
    systemParts.push(
      "The user wants code. Write complete, clean, production-ready, runnable code in properly labeled fenced markdown code blocks (with exact language tags like tsx, python, html, css, js). Include brief setup/run instructions and avoid missing placeholders or TODO stubs."
    );
  } else if (mode === "write") {
    systemParts.push("Focus on clear, polished writing, editing, and tone matching.");
  } else if (mode === "search") {
    systemParts.push("Answer clearly using up-to-date facts and cite key sources when available.");
  } else if (mode === "image") {
    systemParts.push(
      "The user wants to create an image or sticker. Provide a short creative concept and put a vivid, ready-to-render prompt inside a fenced ```prompt code block so they can tap Make it to generate it."
    );
  }
  systemParts.push(
    "When the user asks for code in any mode, return complete runnable code in labeled fenced code blocks with concise instructions."
  );
  const systemPrompt = systemParts.join(" ");
  const maxOutputTokens = think ? 2048 : 1024;
  let fallbackHeader = "";
  let fallbackCode = "";

  // Route to DeepSeek V4.1 Flash (direct DeepSeek API or OpenRouter) when requested or smart-routed
  if (effectiveModel === "deepseek" && mode !== "search") {
    const deepSeekTarget = getDeepSeekTarget(env);
    if (deepSeekTarget) {
      try {
        const payload = {
          model: deepSeekTarget.model,
          messages: buildOpenAiMessages(systemPrompt, body?.messages, true),
          stream: true,
          max_tokens: think ? 3072 : 1200,
          ...(deepSeekTarget.provider === "deepseek"
            ? { thinking: { type: think ? "enabled" : "disabled" } }
            : { reasoning: { effort: think ? "high" : "none" } }),
        };
        const dsResp = await fetchWithTimeout(
          deepSeekTarget.url,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${deepSeekTarget.apiKey}`,
              "Content-Type": "application/json",
              Accept: "text/event-stream",
              ...deepSeekTarget.headers,
            },
            body: JSON.stringify(payload),
          },
          DEEPSEEK_TIMEOUT_MS
        );
        if (dsResp.ok && dsResp.body) {
          return streamOpenAiSse(dsResp, origin, {
            "X-Liqueno-Model": deepSeekTarget.model,
            "X-Liqueno-Route": routeTag,
          });
        }
        const errBody = await dsResp.text().catch(() => "");
        console.error("DeepSeek upstream error:", deepSeekTarget.provider, dsResp.status, errBody.slice(0, 200));
        fallbackCode = classifyProviderStatus(deepSeekTarget.provider, dsResp.status);
      } catch (err) {
        const isAbort = err && typeof err === "object" && err.name === "AbortError";
        console.error("DeepSeek upstream exception:", deepSeekTarget.provider, isAbort ? "timeout" : "network");
        fallbackCode = isAbort ? `${deepSeekTarget.provider}_timeout` : `${deepSeekTarget.provider}_error`;
      }
      if (requestedModel === "auto" && env.NVIDIA_API_KEY) {
        effectiveModel = "qwen4";
      } else if (!env.GEMINI_API_KEY) {
        const status =
          fallbackCode.endsWith("_429") ? 429 : fallbackCode.endsWith("_402") ? 402 : 502;
        return jsonResponse(
          {
            error:
              status === 429
                ? "DeepSeek is busy right now. Please try again in a few seconds."
                : status === 402
                  ? "DeepSeek API credit balance is insufficient."
                  : "DeepSeek is unavailable right now. Please try another model.",
          },
          status,
          origin
        );
      } else {
        fallbackHeader = "gemini";
      }
    } else if (requestedModel === "auto" && env.NVIDIA_API_KEY) {
      effectiveModel = "qwen4";
    } else if (!env.GEMINI_API_KEY) {
      return jsonResponse(
        { error: "DeepSeek API key is not configured yet. Add DEEPSEEK_API_KEY or OPENROUTER_API_KEY." },
        503,
        origin
      );
    } else {
      fallbackHeader = "gemini";
      fallbackCode = "deepseek_missing_key";
    }
  }

  // Route to NVIDIA NIM (Qwen 4 & Nemotron) when requested or smart-routed and NVIDIA_API_KEY is configured
  const nvidiaSpec = Object.prototype.hasOwnProperty.call(NVIDIA_MODELS, effectiveModel)
    ? NVIDIA_MODELS[effectiveModel]
    : null;

  if (nvidiaSpec && mode !== "search") {
    if (env.NVIDIA_API_KEY) {
      const attemptKeys = [];
      const firstKey =
        built.hasImage && !nvidiaSpec.supportsVision ? "nemotron-super" : effectiveModel;
      attemptKeys.push(firstKey);
      for (const fbKey of NVIDIA_MODELS[firstKey].fallbacks || []) {
        if (!attemptKeys.includes(fbKey) && (!built.hasImage || NVIDIA_MODELS[fbKey].supportsVision)) {
          attemptKeys.push(fbKey);
        }
      }

      let timeoutCount = 0;
      for (let i = 0; i < attemptKeys.length; i++) {
        const key = attemptKeys[i];
        const targetSpec = NVIDIA_MODELS[key];
        const attemptTimeout = targetSpec.timeoutMs || NVIDIA_TIMEOUT_MS;
        const callNvidia = async (includeExtras) => {
          const payload = {
            model: targetSpec.id,
            messages: buildOpenAiMessages(systemPrompt, body?.messages, targetSpec.supportsVision),
            stream: true,
            max_tokens: think ? 3072 : 1200,
            temperature: 0.7,
            ...(includeExtras
              ? {
                  top_p: 0.95,
                  // Turn off hidden reasoning trace by default so delta.content is always populated
                  chat_template_kwargs: think
                    ? { enable_thinking: true }
                    : { enable_thinking: false },
                }
              : {}),
          };
          return fetchWithTimeout(
            "https://integrate.api.nvidia.com/v1/chat/completions",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${env.NVIDIA_API_KEY}`,
                "Content-Type": "application/json",
                Accept: "text/event-stream",
              },
              body: JSON.stringify(payload),
            },
            attemptTimeout
          );
        };
        try {
          let nvidiaResp = await callNvidia(true);
          if (nvidiaResp.status === 400) {
            await nvidiaResp.text().catch(() => "");
            nvidiaResp = await callNvidia(false);
          }
          if (nvidiaResp.ok && nvidiaResp.body) {
            const extraHeaders = {
              "X-Liqueno-Model": targetSpec.id,
              "X-Liqueno-Route": routeTag,
            };
            if (i > 0) {
              extraHeaders["X-Liqueno-Fallback"] = key;
              extraHeaders["X-Liqueno-Fallback-Code"] = fallbackCode || "nvidia_error";
            }
            return streamOpenAiSse(nvidiaResp, origin, extraHeaders);
          }
          const errBody = await nvidiaResp.text().catch(() => "");
          console.error("NVIDIA upstream error:", targetSpec.id, nvidiaResp.status, errBody.slice(0, 200));
          if (i === 0) fallbackCode = classifyNvidiaStatus(nvidiaResp.status);
          // On 401/403 (account-level permission block), stop looping other NVIDIA models immediately
          if (nvidiaResp.status === 401 || nvidiaResp.status === 403) break;
        } catch (err) {
          const isAbort = err && typeof err === "object" && err.name === "AbortError";
          console.error("NVIDIA upstream exception:", targetSpec.id, isAbort ? "timeout" : "network");
          if (i === 0) fallbackCode = isAbort ? "nvidia_timeout" : "nvidia_error";
          if (isAbort) {
            timeoutCount += 1;
            // Allow one fallback attempt after a single model times out (e.g. Ultra hanging)
            if (timeoutCount >= 2) break;
          }
        }
      }

      if (!env.GEMINI_API_KEY) {
        return jsonResponse(
          {
            error:
              fallbackCode === "nvidia_429"
                ? "NVIDIA Nemotron is busy right now. Please try again in a few seconds."
                : "NVIDIA Nemotron is unavailable right now. Please try another model.",
          },
          fallbackCode === "nvidia_429" ? 429 : 502,
          origin
        );
      }
      fallbackHeader = "gemini";
    } else if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: "NVIDIA Nemotron API key is not configured yet." }, 503, origin);
    } else {
      fallbackHeader = "gemini";
      fallbackCode = "nvidia_missing_key";
    }
  }

  const basePayload = {
    system_instruction: systemPrompt,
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
  let chosenModel = "gemini-3.5-flash-lite";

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
        chosenModel = payload.model;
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

  const extraHeaders = {
    "X-Liqueno-Model": chosenModel,
    "X-Liqueno-Route": routeTag,
  };
  if (fallbackHeader) extraHeaders["X-Liqueno-Fallback"] = fallbackHeader;
  if (fallbackCode) extraHeaders["X-Liqueno-Fallback-Code"] = fallbackCode;

  return new Response(readable, {
    status: 200,
    headers: {
      ...baseSecurityHeaders(),
      ...corsHeaders(origin),
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      ...extraHeaders,
    },
  });
}

async function handleTts(request, env, origin) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Origin not allowed." }, 403, origin);
  }

  if (!env.GEMINI_API_KEY && !env.ELEVENLABS_API_KEY) {
    return jsonResponse({ error: "Neural voice service is temporarily unavailable." }, 503, origin);
  }

  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipLimit = checkRateLimit(`tts:ip:${clientIp}`, TTS_RATE_LIMIT_MAX_PER_IP);
  if (!ipLimit.allowed) {
    return jsonResponse(
      { error: "Too many voice requests. Please wait a moment." },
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
    return jsonResponse({ error: "Please sign in to use Liqueno voice." }, 401, origin);
  }

  const userLimit = checkRateLimit(
    `tts:uid:${firebaseUser.localId || clientIp}`,
    TTS_RATE_LIMIT_MAX_PER_USER
  );
  if (!userLimit.allowed) {
    return jsonResponse(
      { error: "Voice rate limit reached. Please wait a moment." },
      429,
      origin,
      { "Retry-After": String(userLimit.retryAfterSec) }
    );
  }

  const parsedBody = await readBoundedJson(request, MAX_TTS_REQUEST_BYTES);
  if (parsedBody.error) {
    return jsonResponse({ error: parsedBody.error }, parsedBody.status, origin);
  }

  const text =
    typeof parsedBody.data?.text === "string"
      ? parsedBody.data.text.trim().slice(0, MAX_TTS_CHARS)
      : "";
  if (!text) {
    return jsonResponse({ error: "Text cannot be empty." }, 400, origin);
  }

  const rawVoiceId =
    typeof parsedBody.data?.voiceId === "string" ? parsedBody.data.voiceId.toLowerCase() : "rachel";
  const profile = Object.prototype.hasOwnProperty.call(VOICE_PROFILES, rawVoiceId)
    ? VOICE_PROFILES[rawVoiceId]
    : VOICE_PROFILES.rachel;
  const rawLang =
    typeof parsedBody.data?.language === "string"
      ? parsedBody.data.language.toLowerCase().split("-")[0]
      : "en";
  const langName = LANGUAGE_NAMES[rawLang] || "English";

  if (env.ELEVENLABS_API_KEY) {
    try {
      const elModel = rawLang === "en" ? "eleven_flash_v2_5" : "eleven_multilingual_v2";
      const elResp = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${profile.elevenLabsId}`,
        {
          method: "POST",
          headers: {
            "xi-api-key": env.ELEVENLABS_API_KEY,
            "Content-Type": "application/json",
            Accept: "audio/mpeg",
          },
          body: JSON.stringify({
            text,
            model_id: elModel,
            voice_settings: {
              stability: 0.5,
              similarity_boost: 0.78,
              style: 0.2,
              use_speaker_boost: true,
            },
          }),
        }
      );
      if (elResp.ok) {
        const audioBuf = await elResp.arrayBuffer();
        if (audioBuf.byteLength > 200) {
          return new Response(audioBuf, {
            status: 200,
            headers: {
              ...baseSecurityHeaders(),
              ...corsHeaders(origin),
              "Content-Type": "audio/mpeg",
              "Cache-Control": "no-store",
              "X-TTS-Provider": "elevenlabs",
            },
          });
        }
      } else {
        console.error("ElevenLabs TTS error:", elResp.status);
      }
    } catch (err) {
      console.error("ElevenLabs TTS exception:", err instanceof Error ? err.message : "unknown");
    }
  }

  if (env.GEMINI_API_KEY) {
    const ttsStyle =
      rawLang !== "en" ? `${profile.style}, speaking natural ${langName}` : profile.style;
    const ttsModels = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];
    for (const model of ttsModels) {
      try {
        const gResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "x-goog-api-key": env.GEMINI_API_KEY,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [{ text, speechMetadata: { style: ttsStyle } }],
                },
              ],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: profile.geminiVoice },
                  },
                },
              },
            }),
          }
        );
        if (!gResp.ok) {
          const errText = await gResp.text().catch(() => "");
          console.error("Gemini TTS error:", model, gResp.status, errText.slice(0, 200));
          if (![429, 500, 503, 504].includes(gResp.status)) break;
          continue;
        }
        const json = await gResp.json();
        const inlineData = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (inlineData?.data) {
          const audioBytes = base64ToUint8Array(inlineData.data);
          return new Response(audioBytes, {
            status: 200,
            headers: {
              ...baseSecurityHeaders(),
              ...corsHeaders(origin),
              "Content-Type": inlineData.mimeType || "audio/wav",
              "Cache-Control": "no-store",
              "X-TTS-Provider": "gemini-3.8-tts",
            },
          });
        }
      } catch (err) {
        console.error("Gemini TTS exception:", model, err instanceof Error ? err.message : "unknown");
      }
    }
  }

  return jsonResponse({ error: "Unable to synthesize speech right now." }, 502, origin);
}

function extractGeneratedImage(json) {
  let imageData = "";
  let mimeType = "image/png";
  let textParts = [];

  if (json?.output_image?.data) {
    imageData = String(json.output_image.data);
    mimeType = json.output_image.mime_type || json.output_image.mimeType || "image/png";
  }

  const steps = Array.isArray(json?.steps) ? json.steps : [];
  for (const step of steps) {
    const contentList = Array.isArray(step?.content) ? step.content : [];
    for (const part of contentList) {
      if (part?.type === "text" && typeof part.text === "string" && part.text.trim()) {
        textParts.push(part.text.trim());
      } else if (part?.type === "image" && part.data) {
        imageData = String(part.data);
        mimeType = part.mime_type || part.mimeType || "image/png";
      }
    }
  }

  const outputs = Array.isArray(json?.outputs) ? json.outputs : [];
  for (const out of outputs) {
    if (out?.type === "text" && typeof out.text === "string" && out.text.trim()) {
      textParts.push(out.text.trim());
    } else if (out?.type === "image" && out.data) {
      imageData = String(out.data);
      mimeType = out.mime_type || out.mimeType || "image/png";
    }
  }

  if (typeof json?.output_text === "string" && json.output_text.trim() && textParts.length === 0) {
    textParts.push(json.output_text.trim());
  }

  return {
    data: imageData,
    mimeType,
    text: textParts.join("\n\n").trim(),
  };
}

async function handleImage(request, env, origin) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Origin not allowed." }, 403, origin);
  }

  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "Image generation service is temporarily unavailable." }, 503, origin);
  }

  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipLimit = checkRateLimit(`img:ip:${clientIp}`, IMAGE_RATE_LIMIT_MAX_PER_IP);
  if (!ipLimit.allowed) {
    return jsonResponse(
      { error: "Too many image requests. Please wait a moment and try again." },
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
    return jsonResponse({ error: "Please sign in to generate images." }, 401, origin);
  }

  const userLimit = checkRateLimit(
    `img:uid:${firebaseUser.localId || clientIp}`,
    IMAGE_RATE_LIMIT_MAX_PER_USER
  );
  if (!userLimit.allowed) {
    return jsonResponse(
      { error: "Image rate limit reached. Please wait a minute before generating another image." },
      429,
      origin,
      { "Retry-After": String(userLimit.retryAfterSec) }
    );
  }

  const parsedBody = await readBoundedJson(request, MAX_REQUEST_BYTES);
  if (parsedBody.error) {
    return jsonResponse({ error: parsedBody.error }, parsedBody.status, origin);
  }

  const prompt =
    typeof parsedBody.data?.prompt === "string"
      ? parsedBody.data.prompt.trim().slice(0, MAX_TEXT_CHARS)
      : "";
  if (!prompt) {
    return jsonResponse({ error: "Image prompt cannot be empty." }, 400, origin);
  }

  const inputParts = [{ type: "text", text: prompt }];

  const rawImage = parsedBody.data?.image;
  if (typeof rawImage === "string" && rawImage.startsWith("data:")) {
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(
      rawImage.trim()
    );
    if (!match) {
      return jsonResponse({ error: "Unsupported reference image format." }, 400, origin);
    }
    const refMime = match[1];
    const refB64 = match[2];
    const approxBytes = Math.floor((refB64.length * 3) / 4);
    if (
      !ALLOWED_IMAGE_MIME.has(refMime) ||
      approxBytes > MAX_IMAGE_DECODED_BYTES ||
      !hasValidImageMagicBytes(refB64, refMime)
    ) {
      return jsonResponse({ error: "Invalid or oversized reference image." }, 400, origin);
    }
    inputParts.push({
      type: "image",
      mime_type: refMime,
      data: refB64,
    });
  }

  const imageModels = [
    "gemini-nano-banana-2.1",
    "gemini-3.1-flash-lite-image",
    "gemini-3.1-flash-image",
  ];

  let lastStatus = 502;
  let lastCode = "image_error";
  for (const model of imageModels) {
    try {
      const resp = await fetchWithTimeout(
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        {
          method: "POST",
          headers: {
            "x-goog-api-key": env.GEMINI_API_KEY,
            "Content-Type": "application/json",
            "Api-Revision": "2026-05-20",
          },
          body: JSON.stringify({
            model,
            input: inputParts,
            store: false,
          }),
        },
        IMAGE_TIMEOUT_MS
      );

      if (!resp.ok) {
        lastStatus = resp.status;
        lastCode = `image_${resp.status}`;
        const errText = await resp.text().catch(() => "");
        console.error("Gemini image error:", model, resp.status, errText.slice(0, 200));
        if (resp.status === 401 || resp.status === 403) break;
        continue;
      }

      const json = await resp.json();
      const extracted = extractGeneratedImage(json);
      if (extracted.data) {
        return jsonResponse(
          {
            ok: true,
            model,
            mimeType: extracted.mimeType,
            data: extracted.data,
            text: extracted.text,
          },
          200,
          origin
        );
      }
      lastCode = "image_empty";
    } catch (err) {
      const isAbort = err && typeof err === "object" && err.name === "AbortError";
      lastCode = isAbort ? "image_timeout" : "image_error";
      console.error("Gemini image exception:", model, lastCode);
    }
  }

  return jsonResponse(
    {
      error:
        lastStatus === 429
          ? "Image generation is busy right now. Please try again in a moment."
          : "Could not render the image right now. Liqueno will give you a detailed prompt to retry.",
      code: lastCode,
    },
    lastStatus === 429 ? 429 : 502,
    origin
  );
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
      return jsonResponse(
        {
          ok: true,
          service: "liqueno-chat-proxy",
          providers: {
            gemini: Boolean(env.GEMINI_API_KEY),
            nvidia: Boolean(env.NVIDIA_API_KEY),
            deepseek: Boolean(env.DEEPSEEK_API_KEY || env.OPENROUTER_API_KEY),
            elevenlabs: Boolean(env.ELEVENLABS_API_KEY),
          },
        },
        200,
        origin
      );
    }

    if (url.pathname === "/api/models/test") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method Not Allowed" }, 405, origin);
      }
      return handleModelTest(request, env, origin);
    }

    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method Not Allowed" }, 405, origin);
      }
      return handleChat(request, env, origin);
    }

    if (url.pathname === "/api/image") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method Not Allowed" }, 405, origin);
      }
      return handleImage(request, env, origin);
    }

    if (url.pathname === "/api/tts") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method Not Allowed" }, 405, origin);
      }
      return handleTts(request, env, origin);
    }

    return jsonResponse({ error: "Not Found" }, 404, origin);
  },
};
