import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "dist");
const INDEX_FILE = path.join(DIST_DIR, "index.html");
const PORT = Number.parseInt(process.env.PORT || "8080", 10);
const HOST = "0.0.0.0";
const MAX_BODY_BYTES = 6 * 1024 * 1024; // 6 MB
const MAX_IMAGE_DECODED_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_TEXT_CHARS = 8000;
const ALLOWED_MODES = new Set(["default", "write", "search", "image"]);
const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const ALLOWED_ORIGINS = new Set([
  "https://liqueno.cloud.run",
  "https://liqueno-z6ic4nmsva-el.a.run.app",
  "https://liqueno-693294851966.asia-south1.run.app",
  "http://localhost:8080",
]);

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://accounts.google.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://lh3.googleusercontent.com https://storage.googleapis.com https://*.googleusercontent.com",
  "connect-src 'self' https://liqueno-chat-proxy.notmirudeesh.workers.dev https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com wss://*.firebaseio.com",
  "frame-src 'self' https://polynomial-campaign-j7jcg.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(self)",
  "Content-Security-Policy": CSP_POLICY,
};

let FIREBASE_API_KEY = "";
try {
  const cfgPath = path.join(__dirname, "firebase-applet-config.json");
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  FIREBASE_API_KEY = String(cfg.apiKey || "");
} catch {
  FIREBASE_API_KEY = "";
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_USER = 20;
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
  return bucket.count <= limit;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

async function verifyFirebaseIdToken(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096 || !FIREBASE_API_KEY) {
    return null;
  }
  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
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
    const bytes = Buffer.from(base64Data.slice(0, 24), "base64");
    if (bytes.length < 12) return false;
    if (mime === "image/png") {
      return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }
    if (mime === "image/jpeg") {
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    if (mime === "image/gif") {
      const hdr = bytes.subarray(0, 6).toString("ascii");
      return hdr === "GIF87a" || hdr === "GIF89a";
    }
    if (mime === "image/webp") {
      return (
        bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
        bytes.subarray(8, 12).toString("ascii") === "WEBP"
      );
    }
    return false;
  } catch {
    return false;
  }
}

function buildGeminiInput(messages) {
  const turns = Array.isArray(messages) ? messages.slice(-10) : [];
  if (turns.length === 0) return { items: [] };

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
        } else if (isLast && part?.type === "image_url" && typeof part?.image_url?.url === "string") {
          const match = part.image_url.url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (!match) return { error: "Unsupported image format." };
          const mime = match[1].toLowerCase();
          const b64 = match[2].replace(/\s+/g, "");
          if (!ALLOWED_IMAGE_MIME.has(mime)) {
            return { error: "Only PNG, JPEG, WebP, or GIF images are allowed." };
          }
          if (Math.floor((b64.length * 3) / 4) > MAX_IMAGE_DECODED_BYTES) {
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

async function handleChat(req, res) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: "Origin not allowed." });
    return;
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) {
    sendJson(res, 503, { error: "AI chat is temporarily unavailable." });
    return;
  }

  let firebaseUser = null;
  try {
    firebaseUser = await verifyFirebaseIdToken(req.headers.authorization);
  } catch {
    firebaseUser = null;
  }
  if (!firebaseUser) {
    sendJson(res, 401, { error: "Please sign in to use Liqueno chat." });
    return;
  }

  if (!checkRateLimit(`uid:${firebaseUser.localId || req.socket.remoteAddress}`, RATE_LIMIT_MAX_PER_USER)) {
    sendJson(res, 429, { error: "Rate limit reached. Please wait a moment and try again." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const status = err?.statusCode || 400;
    sendJson(res, status, { error: err instanceof Error ? err.message : "Invalid request" });
    return;
  }

  const built = buildGeminiInput(body.messages);
  if (built.error) {
    sendJson(res, 400, { error: built.error });
    return;
  }
  if (built.items.length === 0) {
    sendJson(res, 400, { error: "Message cannot be empty." });
    return;
  }

  const think = Boolean(body.think);
  const rawMode = typeof body.mode === "string" ? body.mode : "default";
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
  const rawLang = typeof body.preferredLanguage === "string"
    ? body.preferredLanguage.toLowerCase().split("-")[0]
    : "en";
  const preferredLangName = LANGUAGE_NAMES[rawLang] || "English";
  const autoDetectLanguage = body.autoDetectLanguage !== false;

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
    systemParts.push("Use Google Search grounding for up-to-date facts and cite key sources clearly.");
  } else if (mode === "image") {
    systemParts.push("The user wants to create an image or sticker. Provide a crisp creative concept and polished generation prompt, and note clearly if direct image rendering is not enabled yet.");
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
    candidates.push({ ...basePayload, model: "gemini-3.5-flash-lite", tools: [{ type: "google_search" }] });
  }
  candidates.push({ ...basePayload, model: "gemini-3.5-flash-lite" });
  candidates.push({ ...basePayload, model: "gemini-3.1-flash-lite" });

  let upstream = null;
  let lastStatus = 502;
  for (const payload of candidates) {
    try {
      const attempt = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: {
          "x-goog-api-key": geminiApiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (attempt.ok && attempt.body) {
        upstream = attempt;
        break;
      }
      lastStatus = attempt.status;
      if (![429, 503, 504, 500].includes(attempt.status)) break;
    } catch (err) {
      console.error("Upstream Gemini attempt failed:", err);
    }
  }

  if (!upstream || !upstream.body) {
    sendJson(res, lastStatus === 429 ? 429 : 502, {
      error: lastStatus === 429
        ? "AI service is busy right now. Please try again in a few seconds."
        : "Unable to generate a response right now. Please try again.",
    });
    return;
  }

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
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
            res.write(
              `data: ${JSON.stringify({ choices: [{ delta: { content: evt.delta.text } }] })}\n\n`
            );
          }
        } catch {
          // Ignore malformed event lines
        }
      }
    }
    res.write("data: [DONE]\n\n");
  } catch (err) {
    console.error("Streaming error:", err);
  } finally {
    res.end();
  }
}

function sendFile(req, res, filePath, isIndex = false) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const cacheControl = isIndex
    ? "no-cache"
    : filePath.includes(`${path.sep}assets${path.sep}`)
      ? "public, max-age=31536000, immutable"
      : "public, max-age=3600";

  fs.stat(filePath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Content-Type": contentType,
      "Content-Length": stats.size,
      "Cache-Control": cacheControl,
    });

    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on("error", () => {
      if (!res.headersSent) {
        res.writeHead(500, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
      }
      res.end("Internal Server Error");
    });
    stream.pipe(res);
  });
}

const FIREBASE_AUTH_ORIGIN = "https://polynomial-campaign-j7jcg.firebaseapp.com";
const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "accept-encoding",
  "content-encoding",
  "content-length",
]);

async function proxyFirebaseAuth(req, res, rawUrl) {
  let targetUrl;
  try {
    targetUrl = new URL(rawUrl, FIREBASE_AUTH_ORIGIN);
  } catch {
    res.writeHead(400, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  // Strictly limit proxy to Firebase Auth handler endpoints on the exact Firebase origin
  if (
    targetUrl.origin !== FIREBASE_AUTH_ORIGIN ||
    (!targetUrl.pathname.startsWith("/__/auth/") && targetUrl.pathname !== "/__/firebase/init.json")
  ) {
    res.writeHead(403, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  const fwdHeaders = {};
  for (const [k, v] of Object.entries(req.headers)) {
    const low = k.toLowerCase();
    if (!HOP_BY_HOP_HEADERS.has(low) && v !== undefined) {
      fwdHeaders[low] = v;
    }
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: req.method,
      headers: fwdHeaders,
      redirect: "manual",
    });

    const outHeaders = {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "X-Frame-Options": "SAMEORIGIN",
    };

    upstream.headers.forEach((value, key) => {
      const low = key.toLowerCase();
      if (HOP_BY_HOP_HEADERS.has(low) || low === "x-frame-options" || low === "set-cookie") return;
      if (low === "location") {
        outHeaders[key] = value.replaceAll(FIREBASE_AUTH_ORIGIN, "https://liqueno.cloud.run");
        return;
      }
      outHeaders[key] = value;
    });

    const setCookies = typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : [];
    if (setCookies.length > 0) {
      outHeaders["Set-Cookie"] = setCookies;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    outHeaders["Content-Length"] = String(buf.length);
    res.writeHead(upstream.status, outHeaders);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.end(buf);
  } catch (err) {
    console.error("Firebase auth proxy failed:", err);
    res.writeHead(502, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Gateway");
  }
}

const server = http.createServer((req, res) => {
  let pathname = "/";
  try {
    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  if (pathname === "/api/chat") {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }
    void handleChat(req, res);
    return;
  }

  if (pathname.startsWith("/__/auth/") || pathname === "/__/firebase/init.json") {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }
    void proxyFirebaseAuth(req, res, req.url || pathname);
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  const candidate = path.resolve(DIST_DIR, `.${pathname}`);
  const isInsideDist = candidate === DIST_DIR || candidate.startsWith(`${DIST_DIR}${path.sep}`);
  if (!isInsideDist) {
    res.writeHead(403, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  if (pathname !== "/" && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    sendFile(req, res, candidate, path.basename(candidate) === "index.html");
    return;
  }

  if (path.extname(pathname)) {
    res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  sendFile(req, res, INDEX_FILE, true);
});

server.listen(PORT, HOST, () => {
  console.log(`Liqueno listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
