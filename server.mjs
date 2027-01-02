import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "dist");
const INDEX_FILE = path.join(DIST_DIR, "index.html");
const PORT = Number.parseInt(process.env.PORT || "8080", 10);
const HOST = "0.0.0.0";
const MAX_BODY_BYTES = 6 * 1024 * 1024; // 6 MB
const MAX_TTS_BODY_BYTES = 16 * 1024; // 16 KB
const MAX_IMAGE_DECODED_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_TEXT_CHARS = 8000;
const MAX_TTS_CHARS = 1200;
const ALLOWED_MODES = new Set(["default", "write", "search", "image", "code"]);
const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const NVIDIA_MODELS = {
  "nemotron-lightning": { id: "nvidia/nemotron-3.5-lightning-30b-a3b", supportsVision: false },
  "nemotron-super": { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", supportsVision: true },
  "nemotron-ultra": { id: "nvidia/nemotron-3-ultra-550b-a55b", supportsVision: false },
  "nemotron-nano": { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", supportsVision: false },
  qwen4: { id: "qwen/qwen4-35b-a3b", supportsVision: true },
};

function getDeepSeekTarget() {
  if (process.env.DEEPSEEK_API_KEY) {
    return {
      provider: "deepseek",
      url: "https://api.deepseek.com/chat/completions",
      apiKey: process.env.DEEPSEEK_API_KEY,
      model: "deepseek-flash",
      headers: {},
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      provider: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: process.env.OPENROUTER_API_KEY,
      model: "deepseek/deepseek-v4.1-flash-1214",
      headers: {
        "HTTP-Referer": "https://liqueno.cloud.run",
        "X-Title": "Liqueno",
      },
    };
  }
  return null;
}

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

function resolveAutoModel(messages, mode, think, hasImage) {
  if (mode === "search") return { model: "gemini", route: "auto-gemini-search", useThinking: think };
  if (mode === "image") return { model: "gemini", route: "auto-gemini-image", useThinking: think };

  const latestText = extractLatestUserText(messages);
  const isCoding = mode === "code" || CODING_REGEX.test(latestText);
  const isReasoning = think || REASONING_REGEX.test(latestText);
  const isSearch = SEARCH_REGEX.test(latestText);
  const isWriting = mode === "write" || WRITING_REGEX.test(latestText);

  if (isCoding || isReasoning) {
    if (getDeepSeekTarget()) {
      return {
        model: "deepseek",
        route: isReasoning ? "auto-deepseek-reasoning" : "auto-deepseek-code",
        useThinking: think || isReasoning,
      };
    }
    if (process.env.NVIDIA_API_KEY) {
      return { model: "qwen4", route: "auto-qwen4-fallback", useThinking: think || isReasoning };
    }
    return { model: "gemini", route: "auto-gemini", useThinking: think || isReasoning };
  }

  if (isSearch && process.env.GEMINI_API_KEY) {
    return { model: "gemini", route: "auto-gemini-search", useThinking: false };
  }

  if (isWriting && process.env.GEMINI_API_KEY) {
    return { model: "gemini", route: "auto-gemini-write", useThinking: false };
  }

  if (hasImage && process.env.GEMINI_API_KEY) {
    return { model: "gemini", route: "auto-gemini-vision", useThinking: false };
  }

  if (process.env.NVIDIA_API_KEY) {
    return { model: "qwen4", route: "auto-qwen4-fast", useThinking: false };
  }
  return { model: "gemini", route: "auto-gemini", useThinking: think };
}
const VOICE_PROFILES = {
  rachel: { geminiVoice: "Kore", style: "calm, warm, natural studio narrator, conversational and clear", elevenLabsId: "21m00Tcm4TlvDq8ikWAM" },
  adam: { geminiVoice: "Charon", style: "deep, resonant, composed, cinematic male narrator", elevenLabsId: "pNInz6obpgDQGcFmaJgB" },
  bella: { geminiVoice: "Aoede", style: "soft, warm, expressive, friendly storyteller", elevenLabsId: "EXAVITQu4vr4xnSDxMaL" },
  josh: { geminiVoice: "Puck", style: "crisp, confident, upbeat, conversational young male", elevenLabsId: "TxGEqnHWrfWFTfGW9XjX" },
  nova: { geminiVoice: "Leda", style: "warm, natural, friendly, conversational assistant", elevenLabsId: "21m00Tcm4TlvDq8ikWAM" },
  orion: { geminiVoice: "Orus", style: "deep, calm, poised British-accented male", elevenLabsId: "onwK4e9ZLuTAKqWW03F9" },
  aria: { geminiVoice: "Zephyr", style: "bright, lively, expressive female assistant", elevenLabsId: "MF3mGyEYCl7XYWbV9V6O" },
  atlas: { geminiVoice: "Fenrir", style: "clear, steady, articulate, trustworthy male", elevenLabsId: "ErXwobaYiN019PkySvjV" },
  kavya: { geminiVoice: "Sulafat", style: "warm, friendly, natural Indian English female", elevenLabsId: "21m00Tcm4TlvDq8ikWAM" },
  sage: { geminiVoice: "Gacrux", style: "thoughtful, gentle, measured, calm narrator", elevenLabsId: "Xb7hH8MSUJpSbSDYk0k2" },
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
  "media-src 'self' blob: data:",
  "connect-src 'self' https://liqueno-chat-proxy.notmirudeesh.workers.dev https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com wss://*.firebaseio.com",
  "frame-src 'self' https://polynomial-campaign-j7jcg.firebaseapp.com https://accounts.google.com",
  "worker-src 'self'",
  "manifest-src 'self'",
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

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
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
  if (turns.length === 0) return { items: [], hasImage: false };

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

async function handleChat(req, res) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: "Origin not allowed." });
    return;
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  const nvidiaApiKey = process.env.NVIDIA_API_KEY;
  if (!geminiApiKey && !nvidiaApiKey && !getDeepSeekTarget()) {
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

  const rawThink = Boolean(body.think);
  const rawMode = typeof body.mode === "string" ? body.mode : "default";
  const mode = ALLOWED_MODES.has(rawMode) ? rawMode : "default";
  const requestedModel = typeof body.model === "string" ? body.model : "auto";
  const autoDecision =
    requestedModel === "auto"
      ? resolveAutoModel(body.messages, mode, rawThink, built.hasImage)
      : { model: requestedModel, route: requestedModel, useThinking: rawThink };
  let effectiveModel = autoDecision.model;
  const routeTag = autoDecision.route;
  const think = autoDecision.useThinking;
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
    systemParts.push("Use Google Search grounding for up-to-date facts and cite key sources clearly.");
  } else if (mode === "image") {
    systemParts.push("The user wants to create an image or sticker. Provide a short creative concept and put a vivid, ready-to-render prompt inside a fenced ```prompt code block so they can tap Make it to generate it.");
  }
  systemParts.push("When the user asks for code in any mode, return complete runnable code in labeled fenced code blocks with concise instructions.");

  const systemPrompt = systemParts.join(" ");
  const maxOutputTokens = think ? 2048 : 1024;
  let fallbackHeader = "";

  const deepSeekTarget = effectiveModel === "deepseek" ? getDeepSeekTarget() : null;
  if (effectiveModel === "deepseek" && mode !== "search") {
    if (deepSeekTarget) {
      try {
        const dsResp = await fetch(deepSeekTarget.url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${deepSeekTarget.apiKey}`,
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            ...deepSeekTarget.headers,
          },
          body: JSON.stringify({
            model: deepSeekTarget.model,
            messages: buildOpenAiMessages(systemPrompt, body.messages, true),
            stream: true,
            max_tokens: think ? 3072 : 1200,
            ...(deepSeekTarget.provider === "deepseek"
              ? { thinking: { type: think ? "enabled" : "disabled" } }
              : { reasoning: { effort: think ? "high" : "none" } }),
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (dsResp.ok && dsResp.body) {
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Liqueno-Model": deepSeekTarget.model,
            "X-Liqueno-Route": routeTag,
          });
          const reader = dsResp.body.getReader();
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
                  const delta = evt?.choices?.[0]?.delta?.content;
                  if (typeof delta === "string" && delta) {
                    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`);
                  }
                } catch {
                  // Ignore malformed event
                }
              }
            }
            res.write("data: [DONE]\n\n");
          } finally {
            res.end();
          }
          return;
        }
        if (requestedModel === "auto" && nvidiaApiKey) {
          effectiveModel = "qwen4";
        } else if (!geminiApiKey) {
          sendJson(res, dsResp.status === 429 ? 429 : 502, {
            error: "DeepSeek is unavailable right now. Please try again.",
          });
          return;
        } else {
          fallbackHeader = "gemini";
        }
      } catch (err) {
        console.error("DeepSeek request failed:", err);
        if (requestedModel === "auto" && nvidiaApiKey) {
          effectiveModel = "qwen4";
        } else if (!geminiApiKey) {
          sendJson(res, 502, { error: "DeepSeek is unavailable right now. Please try again." });
          return;
        } else {
          fallbackHeader = "gemini";
        }
      }
    } else if (requestedModel === "auto" && nvidiaApiKey) {
      effectiveModel = "qwen4";
    } else if (!geminiApiKey) {
      sendJson(res, 503, { error: "DeepSeek API key is not configured yet." });
      return;
    } else {
      fallbackHeader = "gemini";
    }
  }

  const nvidiaSpec = Object.prototype.hasOwnProperty.call(NVIDIA_MODELS, effectiveModel)
    ? NVIDIA_MODELS[effectiveModel]
    : null;

  if (nvidiaSpec && mode !== "search") {
    if (nvidiaApiKey) {
      const targetSpec = built.hasImage && !nvidiaSpec.supportsVision
        ? NVIDIA_MODELS["nemotron-super"]
        : nvidiaSpec;
      try {
        const nvidiaResp = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${nvidiaApiKey}`,
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            model: targetSpec.id,
            messages: buildOpenAiMessages(systemPrompt, body.messages, targetSpec.supportsVision),
            stream: true,
            max_tokens: think ? 3072 : 1200,
            temperature: 0.7,
            top_p: 0.95,
            chat_template_kwargs: think ? { enable_thinking: true } : { enable_thinking: false },
          }),
          signal: AbortSignal.timeout(18000),
        });
        if (nvidiaResp.ok && nvidiaResp.body) {
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Liqueno-Model": targetSpec.id,
            "X-Liqueno-Route": routeTag,
          });
          const reader = nvidiaResp.body.getReader();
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
                  const delta = evt?.choices?.[0]?.delta?.content;
                  if (typeof delta === "string" && delta) {
                    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`);
                  }
                } catch {
                  // Ignore malformed event
                }
              }
            }
            res.write("data: [DONE]\n\n");
          } finally {
            res.end();
          }
          return;
        }
        if (!geminiApiKey) {
          sendJson(res, nvidiaResp.status === 429 ? 429 : 502, {
            error: "NVIDIA Nemotron is unavailable right now. Please try again.",
          });
          return;
        }
        fallbackHeader = "gemini";
      } catch (err) {
        console.error("Upstream NVIDIA attempt failed:", err);
        if (!geminiApiKey) {
          sendJson(res, 502, { error: "NVIDIA Nemotron is unavailable right now." });
          return;
        }
        fallbackHeader = "gemini";
      }
    } else if (!geminiApiKey) {
      sendJson(res, 503, { error: "NVIDIA Nemotron API key is not configured yet." });
      return;
    } else {
      fallbackHeader = "gemini";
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
    candidates.push({ ...basePayload, model: "gemini-3.5-flash-lite", tools: [{ type: "google_search" }] });
  }
  candidates.push({ ...basePayload, model: "gemini-3.5-flash-lite" });
  candidates.push({ ...basePayload, model: "gemini-3.1-flash-lite" });

  let upstream = null;
  let lastStatus = 502;
  let chosenModel = "gemini-3.5-flash-lite";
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
        chosenModel = payload.model;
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

  const sseHeaders = {
    ...SECURITY_HEADERS,
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Liqueno-Model": chosenModel,
    "X-Liqueno-Route": routeTag,
  };
  if (fallbackHeader) sseHeaders["X-Liqueno-Fallback"] = fallbackHeader;
  res.writeHead(200, sseHeaders);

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

async function handleTts(req, res) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: "Origin not allowed." });
    return;
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  const elevenLabsApiKey = process.env.ELEVENLABS_API_KEY;
  if (!geminiApiKey && !elevenLabsApiKey) {
    sendJson(res, 503, { error: "Neural voice service is temporarily unavailable." });
    return;
  }

  let firebaseUser = null;
  try {
    firebaseUser = await verifyFirebaseIdToken(req.headers.authorization);
  } catch {
    firebaseUser = null;
  }
  if (!firebaseUser) {
    sendJson(res, 401, { error: "Please sign in to use Liqueno voice." });
    return;
  }

  if (!checkRateLimit(`tts:uid:${firebaseUser.localId || req.socket.remoteAddress}`, 30)) {
    sendJson(res, 429, { error: "Voice rate limit reached. Please wait a moment." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req, MAX_TTS_BODY_BYTES);
  } catch (err) {
    sendJson(res, err?.statusCode || 400, { error: err instanceof Error ? err.message : "Invalid request" });
    return;
  }

  const text = typeof body?.text === "string" ? body.text.trim().slice(0, MAX_TTS_CHARS) : "";
  if (!text) {
    sendJson(res, 400, { error: "Text cannot be empty." });
    return;
  }

  const rawVoiceId = typeof body?.voiceId === "string" ? body.voiceId.toLowerCase() : "rachel";
  const profile = Object.prototype.hasOwnProperty.call(VOICE_PROFILES, rawVoiceId)
    ? VOICE_PROFILES[rawVoiceId]
    : VOICE_PROFILES.rachel;
  const rawLang = typeof body?.language === "string" ? body.language.toLowerCase().split("-")[0] : "en";
  const langName = LANGUAGE_NAMES[rawLang] || "English";

  if (elevenLabsApiKey) {
    try {
      const elModel = rawLang === "en" ? "eleven_flash_v2_5" : "eleven_multilingual_v2";
      const elResp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${profile.elevenLabsId}`, {
        method: "POST",
        headers: {
          "xi-api-key": elevenLabsApiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text,
          model_id: elModel,
          voice_settings: { stability: 0.5, similarity_boost: 0.78, style: 0.2, use_speaker_boost: true },
        }),
      });
      if (elResp.ok) {
        const audioBuf = Buffer.from(await elResp.arrayBuffer());
        if (audioBuf.length > 200) {
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            "Content-Type": "audio/mpeg",
            "Content-Length": audioBuf.length,
            "Cache-Control": "no-store",
            "X-TTS-Provider": "elevenlabs",
          });
          res.end(audioBuf);
          return;
        }
      }
    } catch (err) {
      console.error("ElevenLabs TTS failed:", err);
    }
  }

  if (geminiApiKey) {
    const ttsStyle = rawLang !== "en" ? `${profile.style}, speaking natural ${langName}` : profile.style;
    for (const model of ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]) {
      try {
        const gResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "x-goog-api-key": geminiApiKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text, speechMetadata: { style: ttsStyle } }] }],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: profile.geminiVoice } } },
              },
            }),
          }
        );
        if (!gResp.ok) {
          if (![429, 500, 503, 504].includes(gResp.status)) break;
          continue;
        }
        const json = await gResp.json();
        const inlineData = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (inlineData?.data) {
          const audioBuf = Buffer.from(inlineData.data, "base64");
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            "Content-Type": inlineData.mimeType || "audio/wav",
            "Content-Length": audioBuf.length,
            "Cache-Control": "no-store",
            "X-TTS-Provider": "gemini-3.8-tts",
          });
          res.end(audioBuf);
          return;
        }
      } catch (err) {
        console.error("Gemini TTS failed:", model, err);
      }
    }
  }

  sendJson(res, 502, { error: "Unable to synthesize speech right now." });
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

const SITE_ORIGIN = "https://liqueno.cloud.run";

const SEO_ROUTES = {
  "/": {
    title: "Liqueno",
    description:
      "Use Liqueno to answer questions, write code, generate images, chat by voice, and remember past conversations — all in one place. Founded by Mirudeesh.",
    heading: "Liqueno — AI Assistant, Voice Chat, Code & Image Creation",
    body: "Use Liqueno to answer questions, write runnable code, generate images, analyze uploaded photos with detailed prompts, chat by voice in your language, and search past conversations with Recents Memory (RAG). Founded and developed by Mirudeesh.",
  },
  "/overview": {
    title: "Liqueno — Overview",
    description:
      "Explore Liqueno's features: fast AI answers, neural voice assistant, image generation, code writing, Recents Memory (RAG), and Incognito Chat.",
    heading: "Liqueno Overview",
    body: "Liqueno combines fast AI chat (Gemini and NVIDIA Nemotron), lifelike neural voice replies with auto language detection, real image creation, detailed prompts for uploaded images, complete code generation, Recents Memory (RAG), and Incognito Chat. Designed and developed by Mirudeesh.",
  },
  "/auth": {
    title: "Log in or sign up — Liqueno",
    description:
      "Sign in or create your free Liqueno account to start chatting with AI, using Voice Assistant, generating images, and writing code.",
    heading: "Log in or sign up to Liqueno",
    body: "Access your Liqueno account to chat with AI, save Recents, use Voice Assistant, generate images, and write code.",
  },
  "/privacy": {
    title: "Privacy Policy — Liqueno",
    description:
      "Learn how Liqueno collects, protects, and handles your account, chat history, and voice data.",
    heading: "Liqueno Privacy Policy",
    body: "Read how Liqueno handles account authentication, chat history, Incognito mode, microphone permissions, and data protection.",
  },
  "/terms": {
    title: "Terms of Service — Liqueno",
    description:
      "Read the Terms of Service governing your use of Liqueno AI chat, voice, image generation, and code tools.",
    heading: "Liqueno Terms of Service",
    body: "Review the terms and acceptable use policies for Liqueno services provided by Mirudeesh.",
  },
  "/cookies": {
    title: "Cookies Policy — Liqueno",
    description:
      "Information about essential cookies and local storage used by Liqueno for sign-in, theme, voice, and model preferences.",
    heading: "Liqueno Cookies Policy",
    body: "Details about essential authentication cookies and local preferences saved in your browser by Liqueno.",
  },
  "/copyright": {
    title: "Copyright Notice — Liqueno",
    description:
      "Brand, logo, and intellectual property ownership notice for Liqueno.",
    heading: "Liqueno Copyright Notice",
    body: "All Liqueno branding, logos, interface design, and original assets are protected by copyright. Owned by Mirudeesh.",
  },
};

const NOINDEX_PREFIXES = ["/admin", "/settings", "/profile", "/onboarding", "/shared/", "/apk-auth"];

const APK_AUTH_TTL_MS = 120_000;
const APK_AUTH_MAX_SESSIONS = 200;
const apkAuthSessions = new Map();

function pruneApkAuthSessions() {
  const now = Date.now();
  for (const [id, entry] of apkAuthSessions.entries()) {
    if (now - entry.createdAt >= APK_AUTH_TTL_MS) {
      apkAuthSessions.delete(id);
    }
  }
  while (apkAuthSessions.size > APK_AUTH_MAX_SESSIONS) {
    const oldestKey = apkAuthSessions.keys().next().value;
    if (!oldestKey) break;
    apkAuthSessions.delete(oldestKey);
  }
}

function isPlausibleJwt(token) {
  return (
    typeof token === "string" &&
    token.length >= 20 &&
    token.length <= 4096 &&
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  );
}

async function handleApkAuthStart(req, res) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: "Origin not allowed." });
    return;
  }
  const ip = req.socket.remoteAddress || "unknown";
  if (!checkRateLimit(`apkauth:start:${ip}`, 20)) {
    sendJson(res, 429, { error: "Too many sign-in attempts. Please wait a moment." });
    return;
  }
  let body;
  try {
    body = await readJsonBody(req, 4096);
  } catch {
    sendJson(res, 400, { error: "Invalid request." });
    return;
  }
  const challenge = typeof body?.challenge === "string" ? body.challenge.trim() : "";
  if (!/^[A-Za-z0-9_-]{43,64}$/.test(challenge)) {
    sendJson(res, 400, { error: "Invalid sign-in challenge." });
    return;
  }
  pruneApkAuthSessions();
  const sessionId = crypto.randomBytes(16).toString("hex");
  apkAuthSessions.set(sessionId, {
    challenge,
    createdAt: Date.now(),
    payload: null,
  });
  sendJson(res, 200, { sessionId });
}

async function handleApkAuthComplete(req, res) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: "Origin not allowed." });
    return;
  }
  const ip = req.socket.remoteAddress || "unknown";
  if (!checkRateLimit(`apkauth:complete:${ip}`, 20)) {
    sendJson(res, 429, { error: "Too many sign-in attempts. Please wait a moment." });
    return;
  }
  let body;
  try {
    body = await readJsonBody(req, 16384);
  } catch {
    sendJson(res, 400, { error: "Invalid request." });
    return;
  }
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
  const idToken = typeof body?.idToken === "string" ? body.idToken.trim() : "";
  const accessToken =
    typeof body?.accessToken === "string" ? body.accessToken.trim().slice(0, 2048) : "";

  if (!/^[a-f0-9]{32}$/.test(sessionId)) {
    sendJson(res, 400, { error: "Invalid sign-in session." });
    return;
  }
  pruneApkAuthSessions();
  const entry = apkAuthSessions.get(sessionId);
  if (!entry) {
    sendJson(res, 410, { error: "Sign-in session expired. Please retry from the Liqueno app." });
    return;
  }
  if (entry.payload) {
    sendJson(res, 409, { error: "Sign-in session already completed." });
    return;
  }
  if (!isPlausibleJwt(idToken)) {
    sendJson(res, 400, { error: "Invalid Google ID token." });
    return;
  }
  entry.payload = { idToken, accessToken };
  sendJson(res, 200, { ok: true });
}

function handleApkAuthClaim(req, res, parsedUrl) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: "Origin not allowed." });
    return;
  }
  const sessionId = (parsedUrl.searchParams.get("s") || "").trim();
  const verifier = String(req.headers["x-liqueno-verifier"] || "").trim();
  if (!/^[a-f0-9]{32}$/.test(sessionId) || !/^[A-Za-z0-9_-]{32,128}$/.test(verifier)) {
    sendJson(res, 400, { error: "Invalid claim request." });
    return;
  }
  pruneApkAuthSessions();
  const entry = apkAuthSessions.get(sessionId);
  if (!entry) {
    sendJson(res, 410, { status: "expired", error: "Sign-in session expired." });
    return;
  }

  const computedChallenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const a = Buffer.from(computedChallenge, "utf8");
  const b = Buffer.from(entry.challenge, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    sendJson(res, 403, { error: "Verification failed." });
    return;
  }

  if (!entry.payload) {
    sendJson(res, 200, { status: "pending" });
    return;
  }

  const { idToken, accessToken } = entry.payload;
  apkAuthSessions.delete(sessionId); // Single-use: destroy immediately on claim
  sendJson(res, 200, { status: "ready", idToken, accessToken });
}

let cachedIndexTemplate = null;
let cachedIndexMtime = 0;

function getIndexTemplate() {
  const stats = fs.statSync(INDEX_FILE);
  if (!cachedIndexTemplate || stats.mtimeMs !== cachedIndexMtime) {
    cachedIndexTemplate = fs.readFileSync(INDEX_FILE, "utf8");
    cachedIndexMtime = stats.mtimeMs;
  }
  return cachedIndexTemplate;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sendSpaHtml(req, res, pathname) {
  try {
    const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
    const isNoIndex = NOINDEX_PREFIXES.some(
      (prefix) => cleanPath === prefix || cleanPath.startsWith(prefix)
    );
    const meta = SEO_ROUTES[cleanPath];
    const canonicalUrl = `${SITE_ORIGIN}${cleanPath === "/" ? "/" : cleanPath}`;
    let html = getIndexTemplate();

    if (isNoIndex) {
      html = html.replace(
        /<meta name="robots" content="[^"]*"\s*\/?>/i,
        '<meta name="robots" content="noindex, nofollow" />'
      );
    } else if (meta) {
      const t = escapeHtml(meta.title);
      const d = escapeHtml(meta.description);
      const u = escapeHtml(canonicalUrl);
      html = html
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${t}</title>`)
        .replace(
          /<meta name="description" content="[^"]*"\s*\/?>/i,
          `<meta name="description" content="${d}" />`
        )
        .replace(
          /<link rel="canonical" href="[^"]*"\s*\/?>/i,
          `<link rel="canonical" href="${u}" />`
        )
        .replace(
          /<meta property="og:url" content="[^"]*"\s*\/?>/i,
          `<meta property="og:url" content="${u}" />`
        )
        .replace(
          /<meta property="og:title" content="[^"]*"\s*\/?>/i,
          `<meta property="og:title" content="${t}" />`
        )
        .replace(
          /<meta property="og:description" content="[^"]*"\s*\/?>/i,
          `<meta property="og:description" content="${d}" />`
        )
        .replace(
          /<meta name="twitter:title" content="[^"]*"\s*\/?>/i,
          `<meta name="twitter:title" content="${t}" />`
        )
        .replace(
          /<meta name="twitter:description" content="[^"]*"\s*\/?>/i,
          `<meta name="twitter:description" content="${d}" />`
        )
        .replace(
          '<div id="root"></div>',
          `<div id="root"><main style="min-height:100vh;background:#1d2021;color:#e4e4e7;font-family:Inter,system-ui,sans-serif;padding:2rem;max-width:48rem;margin:0 auto;"><h1>${escapeHtml(meta.heading)}</h1><p>${escapeHtml(meta.body)}</p><nav aria-label="Liqueno navigation"><a href="${SITE_ORIGIN}/overview" style="color:#818cf8;margin-right:1rem;">Overview</a><a href="${SITE_ORIGIN}/auth" style="color:#818cf8;margin-right:1rem;">Log in or sign up</a><a href="${SITE_ORIGIN}/privacy" style="color:#818cf8;margin-right:1rem;">Privacy</a><a href="${SITE_ORIGIN}/terms" style="color:#818cf8;margin-right:1rem;">Terms</a><a href="${SITE_ORIGIN}/cookies" style="color:#818cf8;margin-right:1rem;">Cookies</a><a href="${SITE_ORIGIN}/copyright" style="color:#818cf8;">Copyright</a></nav></main></div>`
        );
    }

    const buf = Buffer.from(html, "utf8");
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": buf.length,
      "Cache-Control": "no-cache",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.end(buf);
  } catch {
    sendFile(req, res, INDEX_FILE, true);
  }
}

const server = http.createServer((req, res) => {
  let pathname = "/";
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  if (pathname === "/health" && (req.method === "GET" || req.method === "HEAD")) {
    if (req.method === "HEAD") {
      res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": "application/json; charset=utf-8" });
      res.end();
      return;
    }
    sendJson(res, 200, {
      ok: true,
      service: "liqueno-web",
      providers: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        nvidia: Boolean(process.env.NVIDIA_API_KEY),
        deepseek: Boolean(process.env.DEEPSEEK_API_KEY || process.env.OPENROUTER_API_KEY),
        elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
      },
    });
    return;
  }

  if (pathname === "/api/tts") {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }
    void handleTts(req, res);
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

  if (pathname === "/api/apk-auth/start") {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }
    void handleApkAuthStart(req, res);
    return;
  }

  if (pathname === "/api/apk-auth/complete") {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }
    void handleApkAuthComplete(req, res);
    return;
  }

  if (pathname === "/api/apk-auth/claim") {
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }
    handleApkAuthClaim(req, res, parsedUrl);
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

  sendSpaHtml(req, res, pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`Liqueno listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
