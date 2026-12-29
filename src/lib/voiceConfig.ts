export interface VoiceLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  bcp47: string;
}

export const VOICE_LANGUAGES: VoiceLanguageOption[] = [
  { code: "en", label: "English", nativeLabel: "English", bcp47: "en-US" },
  { code: "hi", label: "Hindi", nativeLabel: "हिन्दी", bcp47: "hi-IN" },
  { code: "ta", label: "Tamil", nativeLabel: "தமிழ்", bcp47: "ta-IN" },
  { code: "te", label: "Telugu", nativeLabel: "తెలుగు", bcp47: "te-IN" },
  { code: "ml", label: "Malayalam", nativeLabel: "മലയാളം", bcp47: "ml-IN" },
  { code: "kn", label: "Kannada", nativeLabel: "ಕನ್ನಡ", bcp47: "kn-IN" },
  { code: "es", label: "Spanish", nativeLabel: "Español", bcp47: "es-ES" },
  { code: "fr", label: "French", nativeLabel: "Français", bcp47: "fr-FR" },
  { code: "de", label: "German", nativeLabel: "Deutsch", bcp47: "de-DE" },
  { code: "ja", label: "Japanese", nativeLabel: "日本語", bcp47: "ja-JP" },
  { code: "zh", label: "Chinese", nativeLabel: "中文", bcp47: "zh-CN" },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", bcp47: "ar-SA" },
];

export const VOICE_PRESET_KEY = "liqueno_voice_preset";
export const DEVICE_VOICE_KEY = "liqueno_device_voice_uri";
export const VOICE_LANGUAGE_KEY = "liqueno_voice_language";
export const VOICE_AUTO_DETECT_KEY = "liqueno_voice_auto_detect";

export const DEFAULT_VOICE_LANGUAGE = "en";
export const DEFAULT_VOICE_PRESET_ID = "rachel";

export interface VoicePresetMeta {
  id: string;
  name: string;
  description: string;
  category: "elevenlabs-style" | "classic";
  badge: string;
  accent: string;
  rate: number;
  pitch: number;
  langHint?: string;
  preferFemale?: boolean;
  nameHints: string[];
  neuralStyle: string;
}

export const VOICE_PRESETS: VoicePresetMeta[] = [
  {
    id: "rachel",
    name: "Rachel",
    description: "Calm, warm studio narrator · Expressive English",
    category: "elevenlabs-style",
    badge: "Studio Neural",
    accent: "from-violet-500 to-indigo-600",
    rate: 0.98,
    pitch: 1.02,
    langHint: "en-US",
    preferFemale: true,
    nameHints: ["samantha", "aria", "jenny", "ava", "google us english", "natural", "female"],
    neuralStyle: "calm, warm, natural studio narrator, conversational and clear",
  },
  {
    id: "adam",
    name: "Adam",
    description: "Deep, resonant & cinematic · Documentary male",
    category: "elevenlabs-style",
    badge: "Studio Neural",
    accent: "from-slate-600 to-indigo-800",
    rate: 0.93,
    pitch: 0.84,
    langHint: "en-US",
    preferFemale: false,
    nameHints: ["daniel", "guy", "andrew", "george", "google uk english male", "david", "male"],
    neuralStyle: "deep, resonant, composed, cinematic male narrator",
  },
  {
    id: "bella",
    name: "Bella",
    description: "Soft, engaging storyteller · Lifelike female",
    category: "elevenlabs-style",
    badge: "Studio Neural",
    accent: "from-rose-400 to-violet-600",
    rate: 0.99,
    pitch: 1.08,
    langHint: "en-US",
    preferFemale: true,
    nameHints: ["emma", "jenny", "aria", "serena", "kate", "google us english", "female"],
    neuralStyle: "soft, warm, expressive, friendly storyteller",
  },
  {
    id: "josh",
    name: "Josh",
    description: "Crisp, confident & energetic · Conversational male",
    category: "elevenlabs-style",
    badge: "Studio Neural",
    accent: "from-blue-500 to-cyan-600",
    rate: 1.04,
    pitch: 0.95,
    langHint: "en-US",
    preferFemale: false,
    nameHints: ["christopher", "ryan", "mark", "alex", "guy", "male"],
    neuralStyle: "crisp, confident, upbeat, conversational young male",
  },
  {
    id: "nova",
    name: "Nova",
    description: "Warm & natural assistant (English)",
    category: "classic",
    badge: "Neural",
    accent: "from-cyan-400 to-blue-600",
    rate: 1.0,
    pitch: 1.06,
    langHint: "en-US",
    preferFemale: true,
    nameHints: ["google us english", "samantha", "aria", "jenny", "zira", "natural", "female"],
    neuralStyle: "warm, natural, friendly, conversational assistant",
  },
  {
    id: "orion",
    name: "Orion",
    description: "Deep & calm (English UK)",
    category: "classic",
    badge: "Neural",
    accent: "from-indigo-400 to-blue-700",
    rate: 0.94,
    pitch: 0.86,
    langHint: "en-GB",
    preferFemale: false,
    nameHints: ["google uk english male", "daniel", "david", "guy", "george", "male"],
    neuralStyle: "deep, calm, poised British-accented male",
  },
  {
    id: "aria",
    name: "Aria",
    description: "Bright & expressive (English)",
    category: "classic",
    badge: "Neural",
    accent: "from-sky-400 to-violet-500",
    rate: 1.05,
    pitch: 1.12,
    langHint: "en-US",
    preferFemale: true,
    nameHints: ["aria", "jenny", "ava", "emma", "siri", "google us english"],
    neuralStyle: "bright, lively, expressive female assistant",
  },
  {
    id: "atlas",
    name: "Atlas",
    description: "Clear & steady (English)",
    category: "classic",
    badge: "Neural",
    accent: "from-blue-500 to-slate-700",
    rate: 0.98,
    pitch: 0.92,
    langHint: "en-US",
    preferFemale: false,
    nameHints: ["guy", "mark", "alex", "andrew", "ryan", "christopher"],
    neuralStyle: "clear, steady, articulate, trustworthy male",
  },
  {
    id: "kavya",
    name: "Kavya",
    description: "Indian English · Warm & friendly",
    category: "classic",
    badge: "Neural · IN",
    accent: "from-teal-400 to-blue-600",
    rate: 0.98,
    pitch: 1.04,
    langHint: "en-IN",
    preferFemale: true,
    nameHints: ["heera", "neerja", "rishi", "india", "en-in", "hindi"],
    neuralStyle: "warm, friendly, natural Indian English female",
  },
  {
    id: "sage",
    name: "Sage",
    description: "Thoughtful & measured (UK)",
    category: "classic",
    badge: "Neural · UK",
    accent: "from-emerald-400 to-cyan-600",
    rate: 0.9,
    pitch: 0.96,
    langHint: "en-GB",
    preferFemale: true,
    nameHints: ["google uk english female", "libby", "serena", "kate", "sonia"],
    neuralStyle: "thoughtful, gentle, measured, calm narrator",
  },
];

export function getVoiceLanguageOption(code: string): VoiceLanguageOption {
  const normalized = (code || DEFAULT_VOICE_LANGUAGE).toLowerCase().split("-")[0];
  return VOICE_LANGUAGES.find((l) => l.code === normalized) || VOICE_LANGUAGES[0];
}

export function getStoredVoiceLanguage(): string {
  try {
    const raw = localStorage.getItem(VOICE_LANGUAGE_KEY);
    if (raw) return getVoiceLanguageOption(raw).code;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_VOICE_LANGUAGE;
}

export function setStoredVoiceLanguage(code: string) {
  try {
    const opt = getVoiceLanguageOption(code);
    localStorage.setItem(VOICE_LANGUAGE_KEY, opt.code);
  } catch {
    // Ignore storage errors
  }
}

export function getStoredVoiceAutoDetect(): boolean {
  try {
    const raw = localStorage.getItem(VOICE_AUTO_DETECT_KEY);
    if (raw === "false") return false;
  } catch {
    // Ignore storage errors
  }
  return true;
}

export function setStoredVoiceAutoDetect(enabled: boolean) {
  try {
    localStorage.setItem(VOICE_AUTO_DETECT_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export function getStoredVoicePresetId(): string {
  try {
    const raw = localStorage.getItem(VOICE_PRESET_KEY);
    if (raw && VOICE_PRESETS.some((p) => p.id === raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_VOICE_PRESET_ID;
}

export function setStoredVoicePresetId(id: string) {
  try {
    if (VOICE_PRESETS.some((p) => p.id === id)) {
      localStorage.setItem(VOICE_PRESET_KEY, id);
    }
  } catch {
    // Ignore storage errors
  }
}

const SCRIPT_DETECTORS: Array<{ code: string; regex: RegExp }> = [
  { code: "ta", regex: /[\u0B80-\u0BFF]/g }, // Tamil
  { code: "hi", regex: /[\u0900-\u097F]/g }, // Devanagari (Hindi/Marathi)
  { code: "te", regex: /[\u0C00-\u0C7F]/g }, // Telugu
  { code: "ml", regex: /[\u0D00-\u0D7F]/g }, // Malayalam
  { code: "kn", regex: /[\u0C80-\u0CFF]/g }, // Kannada
  { code: "ar", regex: /[\u0600-\u06FF]/g }, // Arabic
  { code: "ja", regex: /[\u3040-\u30FF]/g }, // Hiragana / Katakana
  { code: "zh", regex: /[\u4E00-\u9FFF]/g }, // CJK Han
];

const LATIN_MARKERS: Record<string, string[]> = {
  es: ["hola", "gracias", "cómo", "como", "qué", "que", "estás", "estas", "buenos", "días", "por", "para", "quiero", "puedes"],
  fr: ["bonjour", "merci", "comment", "salut", "ça", "vous", "avec", "pour", "suis", "pouvez", "très", "être", "est-ce"],
  de: ["hallo", "danke", "wie", "geht", "ich", "nicht", "und", "bitte", "kannst", "was", "ist", "eine", "guten"],
  ta: ["vanakkam", "eppadi", "irukkinga", "irukka", "nanri", "sollunga", "ennoda", "ungalukku", "tamizh", "enna"],
  hi: ["namaste", "kaise", "kya", "hai", "hain", "mera", "aap", "tum", "dhanyavaad", "shukriya", "batao", "karo"],
  te: ["namaskaram", "ela", "unnaru", "dhanyavadalu", "cheppandi", "enti"],
  ml: ["namaskaram", "sughamano", "nanni", "parayu", "entha"],
  kn: ["namaskara", "hegidira", "dhanyavadagalu", "heli", "enu"],
};

/**
 * Detects the dominant language code from spoken or written text.
 * Checks Unicode scripts first (high confidence), then common Latin/Romanized markers.
 */
export function detectLanguageCode(text: string, fallbackCode = DEFAULT_VOICE_LANGUAGE): string {
  const sample = (text || "").trim();
  if (!sample) return getVoiceLanguageOption(fallbackCode).code;

  // 1. Check non-Latin Unicode scripts first
  let bestScript: string | null = null;
  let bestCount = 0;
  for (const { code, regex } of SCRIPT_DETECTORS) {
    const matches = sample.match(regex);
    if (matches && matches.length > bestCount) {
      bestCount = matches.length;
      bestScript = code;
    }
  }
  if (bestScript && bestCount >= 2) {
    return bestScript;
  }

  // 2. Check Latin-script / Romanized markers
  const words = sample
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

  if (words.length > 0) {
    let bestLang: string | null = null;
    let bestScore = 0;
    for (const [code, markers] of Object.entries(LATIN_MARKERS)) {
      let score = 0;
      for (const w of words) {
        if (markers.includes(w)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestLang = code;
      }
    }
    if (bestLang && (bestScore >= 2 || (words.length <= 3 && bestScore >= 1))) {
      return bestLang;
    }
  }

  return getVoiceLanguageOption(fallbackCode).code;
}
