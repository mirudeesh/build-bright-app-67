export type LiquenoModelId =
  | "auto"
  | "nemotron-lightning"
  | "nemotron-super"
  | "nemotron-ultra"
  | "nemotron-nano";

export interface LiquenoModelOption {
  id: LiquenoModelId;
  name: string;
  shortName: string;
  provider: "gemini" | "nvidia";
  description: string;
  badge?: string;
  supportsVision: boolean;
  limited?: boolean;
}

export const AI_MODEL_KEY = "liqueno_ai_model";
export const ENABLED_MODELS_KEY = "liqueno_enabled_models";
export const MODELS_CHANGED_EVENT = "liqueno:models-changed";
export const DEFAULT_AI_MODEL_ID: LiquenoModelId = "auto";

export const AI_MODELS: LiquenoModelOption[] = [
  {
    id: "auto",
    name: "Auto (Gemini)",
    shortName: "Auto",
    provider: "gemini",
    description: "Fast & multimodal default (no extra key needed)",
    badge: "Default",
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
  try {
    const raw = localStorage.getItem(ENABLED_MODELS_KEY);
    if (!raw) return [...ALL_MODEL_IDS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...ALL_MODEL_IDS];
    const valid = parsed.filter(
      (id): id is LiquenoModelId =>
        typeof id === "string" && AI_MODELS.some((m) => m.id === id)
    );
    const deduped = Array.from(new Set(valid));
    return deduped.length > 0 ? deduped : [DEFAULT_AI_MODEL_ID];
  } catch {
    return [...ALL_MODEL_IDS];
  }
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
