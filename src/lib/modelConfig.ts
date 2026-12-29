export type LiquenoModelId =
  | "auto"
  | "nemotron-lightning"
  | "nemotron-super"
  | "nemotron-ultra";

export interface LiquenoModelOption {
  id: LiquenoModelId;
  name: string;
  shortName: string;
  provider: "gemini" | "nvidia";
  description: string;
  badge?: string;
  supportsVision: boolean;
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
    description: "550B MoE (55B active) · Frontier deep reasoning",
    badge: "NVIDIA · 550B",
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

export interface ProviderStatus {
  gemini: boolean;
  nvidia: boolean;
  elevenlabs: boolean;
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
