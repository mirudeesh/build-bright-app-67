export type LiquenoModelId =
  | "auto"
  | "gemini"
  | "deepseek"
  | "qwen4"
  | "nemotron-lightning"
  | "nemotron-super"
  | "nemotron-ultra"
  | "nemotron-nano";

export interface LiquenoModelOption {
  id: LiquenoModelId;
  name: string;
  shortName: string;
  provider: "auto" | "gemini" | "nvidia" | "deepseek";
  description: string;
  badge?: string;
  supportsVision: boolean;
  limited?: boolean;
}

export const AI_MODEL_KEY = "liqueno_ai_model";
export const ENABLED_MODELS_KEY = "liqueno_enabled_models";
export const MODELS_CHANGED_EVENT = "liqueno:models-changed";
export const AUTO_ROUTE_EVENT = "liqueno:auto-route";
export const DEFAULT_AI_MODEL_ID: LiquenoModelId = "auto";

export function describeAutoRoute(route?: string | null): { modelShort: string; reason: string } | null {
  switch (route) {
    case "auto-qwen4-fast":
      return { modelShort: "Qwen 4", reason: "fast reply" };
    case "auto-qwen4-fallback":
      return { modelShort: "Qwen 4", reason: "fallback" };
    case "auto-deepseek-code":
      return { modelShort: "DeepSeek", reason: "coding" };
    case "auto-deepseek-reasoning":
      return { modelShort: "DeepSeek", reason: "reasoning" };
    case "auto-gemini-search":
    case "auto-search":
      return { modelShort: "Gemini", reason: "search" };
    case "auto-gemini-write":
      return { modelShort: "Gemini", reason: "writing" };
    case "auto-gemini-image":
      return { modelShort: "Gemini", reason: "image prompt" };
    case "auto-gemini-vision":
      return { modelShort: "Gemini", reason: "vision" };
    case "auto-gemini":
      return { modelShort: "Gemini", reason: "default" };
    default:
      return null;
  }
}

export const AI_MODELS: LiquenoModelOption[] = [
  {
    id: "auto",
    name: "Auto (Smart)",
    shortName: "Auto",
    provider: "auto",
    description: "Picks Qwen 4 (fast), DeepSeek (coding & reasoning), or Gemini (search, writing & vision)",
    badge: "Smart",
    supportsVision: true,
  },
  {
    id: "gemini",
    name: "Google Gemini",
    shortName: "Gemini",
    provider: "gemini",
    description: "Fast multimodal, writing, web search & image prompts",
    badge: "Google · VL",
    supportsVision: true,
  },
  {
    id: "deepseek",
    name: "DeepSeek V4.1 Flash",
    shortName: "DeepSeek",
    provider: "deepseek",
    description: "552B MoE · Vision, coding, reasoning & 1M context",
    badge: "DeepSeek · VL",
    supportsVision: true,
  },
  {
    id: "qwen4",
    name: "Qwen 4 35B-A3B",
    shortName: "Qwen 4",
    provider: "nvidia",
    description: "35B MoE (3B active) · Vision, coding, reasoning & 1M context",
    badge: "Qwen · VL",
    supportsVision: true,
  },
  {
    id: "nemotron-lightning",
    name: "NVIDIA Nemotron 3.5 Lightning",
    shortName: "Nemotron 3.5",
    provider: "nvidia",
    description: "30B MoE (3B active) · Ultra-fast reasoning & coding",
    badge: "NVIDIA",
    supportsVision: false,
  },
  {
    id: "nemotron-super",
    name: "NVIDIA Nemotron 3.5 Super VL",
    shortName: "Nemotron VL",
    provider: "nvidia",
    description: "120B MoE (12B active) · Strong reasoning & image vision",
    badge: "NVIDIA · VL",
    supportsVision: true,
  },
  {
    id: "nemotron-ultra",
    name: "NVIDIA Nemotron 3 Ultra",
    shortName: "Nemotron Ultra",
    provider: "nvidia",
    description: "550B MoE · Requires NVIDIA account access (falls back to Super VL)",
    badge: "Limited",
    supportsVision: false,
    limited: true,
  },
  {
    id: "nemotron-nano",
    name: "NVIDIA Nemotron 3 Nano Omni",
    shortName: "Nemotron Nano",
    provider: "nvidia",
    description: "30B MoE · Fast omni-modal reasoning",
    badge: "NVIDIA · Omni",
    supportsVision: false,
  },
];

const ALL_MODEL_IDS: LiquenoModelId[] = AI_MODELS.map((m) => m.id);

function emitModelsChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MODELS_CHANGED_EVENT));
  }
}

export function getModelOption(id?: string | null): LiquenoModelOption {
  return AI_MODELS.find((m) => m.id === id) || AI_MODELS[0];
}

export function getStoredEnabledModelIds(): LiquenoModelId[] {
  return [...ALL_MODEL_IDS];
}

export function getEnabledModels(): LiquenoModelOption[] {
  const enabledSet = new Set(getStoredEnabledModelIds());
  return AI_MODELS.filter((m) => enabledSet.has(m.id));
}

export function getStoredModelId(): LiquenoModelId {
  const enabled = getStoredEnabledModelIds();
  try {
    const raw = localStorage.getItem(AI_MODEL_KEY);
    if (raw && enabled.includes(raw as LiquenoModelId)) {
      return raw as LiquenoModelId;
    }
  } catch {
    // Ignore storage errors
  }
  return enabled[0] || DEFAULT_AI_MODEL_ID;
}

export function setStoredModelId(id: LiquenoModelId) {
  try {
    if (AI_MODELS.some((m) => m.id === id)) {
      localStorage.setItem(AI_MODEL_KEY, id);
      emitModelsChanged();
    }
  } catch {
    // Ignore storage errors
  }
}

export function setStoredEnabledModelIds(ids: LiquenoModelId[]): LiquenoModelId[] {
  const valid = Array.from(
    new Set(ids.filter((id) => AI_MODELS.some((m) => m.id === id)))
  );
  const next = valid.length > 0 ? valid : [DEFAULT_AI_MODEL_ID];
  try {
    localStorage.setItem(ENABLED_MODELS_KEY, JSON.stringify(next));
    const current = localStorage.getItem(AI_MODEL_KEY);
    if (!current || !next.includes(current as LiquenoModelId)) {
      localStorage.setItem(AI_MODEL_KEY, next[0]);
    }
    emitModelsChanged();
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function getChatEndpoint(): string {
  return import.meta.env.VITE_CHAT_API_URL?.trim() || "/api/chat";
}

export function getTtsEndpoint(): string {
  const chatUrl = getChatEndpoint();
  if (/\/api\/chat\/?$/.test(chatUrl)) {
    return chatUrl.replace(/\/api\/chat\/?$/, "/api/tts");
  }
  return "/api/tts";
}

export function getImageEndpoint(): string {
  const chatUrl = getChatEndpoint();
  if (/\/api\/chat\/?$/.test(chatUrl)) {
    return chatUrl.replace(/\/api\/chat\/?$/, "/api/image");
  }
  return "/api/image";
}

export function getHealthEndpoint(): string {
  const chatUrl = getChatEndpoint();
  if (/\/api\/chat\/?$/.test(chatUrl)) {
    return chatUrl.replace(/\/api\/chat\/?$/, "/health");
  }
  return "/health";
}

export function getModelTestEndpoint(): string {
  const chatUrl = getChatEndpoint();
  if (/\/api\/chat\/?$/.test(chatUrl)) {
    return chatUrl.replace(/\/api\/chat\/?$/, "/api/models/test");
  }
  return "/api/models/test";
}

export interface ProviderStatus {
  gemini: boolean;
  nvidia: boolean;
  deepseek?: boolean;
  elevenlabs: boolean;
}

export interface ModelProbeResult {
  id: LiquenoModelId;
  ok: boolean;
  status: number;
  code: string;
  latencyMs: number;
}

export function describeFallbackReason(code?: string | null): string {
  switch (code) {
    case "nvidia_404":
      return "not enabled on your NVIDIA account (404 Function not found)";
    case "nvidia_401":
      return "NVIDIA API key unauthorized — enable Public API Endpoints on build.nvidia.com (401)";
    case "nvidia_403":
      return "blocked by NVIDIA account permissions (403)";
    case "nvidia_429":
      return "rate limited by NVIDIA right now (429)";
    case "nvidia_timeout":
      return "NVIDIA timed out (account may need Public API Endpoints enabled)";
    case "nvidia_missing_key":
      return "NVIDIA_API_KEY not configured";
    case "nvidia_empty":
      return "returned an empty response";
    case "deepseek_missing_key":
      return "add DEEPSEEK_API_KEY or OPENROUTER_API_KEY in Cloudflare Worker secrets";
    case "deepseek_401":
    case "openrouter_401":
      return "API key unauthorized (401)";
    case "deepseek_402":
    case "openrouter_402":
      return "insufficient API credit balance (402)";
    case "deepseek_403":
    case "openrouter_403":
      return "blocked by API permissions (403)";
    case "deepseek_404":
    case "openrouter_404":
      return "model endpoint not found (404)";
    case "deepseek_429":
    case "openrouter_429":
      return "rate limited right now (429)";
    case "deepseek_timeout":
    case "openrouter_timeout":
      return "request timed out";
    case "deepseek_empty":
    case "openrouter_empty":
      return "returned an empty response";
    default:
      return "temporarily unavailable";
  }
}

export async function fetchProviderStatus(): Promise<ProviderStatus | null> {
  try {
    const resp = await fetch(getHealthEndpoint(), { method: "GET" });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (data?.providers && typeof data.providers === "object") {
      return {
        gemini: Boolean(data.providers.gemini),
        nvidia: Boolean(data.providers.nvidia),
        deepseek: Boolean(data.providers.deepseek),
        elevenlabs: Boolean(data.providers.elevenlabs),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function testAllModels(idToken: string): Promise<ModelProbeResult[] | null> {
  try {
    const resp = await fetch(getModelTestEndpoint(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (Array.isArray(data?.results)) {
      return data.results as ModelProbeResult[];
    }
    return null;
  } catch {
    return null;
  }
}
