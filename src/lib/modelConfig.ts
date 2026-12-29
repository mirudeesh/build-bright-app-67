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

export function getModelOption(id?: string | null): LiquenoModelOption {
  return AI_MODELS.find((m) => m.id === id) || AI_MODELS[0];
}

export function getStoredModelId(): LiquenoModelId {
  try {
    const raw = localStorage.getItem(AI_MODEL_KEY);
    if (raw && AI_MODELS.some((m) => m.id === raw)) {
      return raw as LiquenoModelId;
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_AI_MODEL_ID;
}

export function setStoredModelId(id: LiquenoModelId) {
  try {
    if (AI_MODELS.some((m) => m.id === id)) {
      localStorage.setItem(AI_MODEL_KEY, id);
    }
  } catch {
    // Ignore storage errors
  }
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
