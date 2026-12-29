import { auth } from "@/lib/firebase";
import { getTtsEndpoint } from "@/lib/modelConfig";
import {
  DEVICE_VOICE_KEY,
  getStoredVoiceLanguage,
  getStoredVoicePresetId,
  getVoiceLanguageOption,
  VOICE_PRESETS,
  type VoicePresetMeta,
} from "@/lib/voiceConfig";

export type TtsPlaybackProvider = "elevenlabs" | "gemini-3.8-tts" | "browser";

export interface SpeakOptions {
  text: string;
  voiceId?: string;
  language?: string;
  deviceVoiceUri?: string;
  onStart?: (provider: TtsPlaybackProvider) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

const MAX_TTS_CHARS = 900;

let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeAbort: AbortController | null = null;
let activeRunId = 0;

// Tiny silent WAV used to unlock HTMLAudioElement playback on iOS/Android user gestures
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

export function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " code snippet ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#>*_~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function unlockAudioPlayback() {
  try {
    const audio = new Audio(SILENT_WAV_DATA_URI);
    audio.volume = 0;
    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {});
    }
  } catch {
    // Ignore unlock errors
  }
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.getVoices();
    }
  } catch {
    // Ignore
  }
}

export function stopAllSpeech() {
  activeRunId += 1;
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio.src = "";
    } catch {
      // Ignore audio stop errors
    }
    activeAudio = null;
  }
  if (activeObjectUrl) {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // Ignore
    }
    activeObjectUrl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

async function waitForBrowserVoices(timeoutMs = 700): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const synth = window.speechSynthesis;
  const existing = synth.getVoices();
  if (existing.length > 0) return existing;

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      synth.removeEventListener?.("voiceschanged", onChange);
      resolve(synth.getVoices());
    };
    const onChange = () => {
      if (synth.getVoices().length > 0) finish();
    };
    synth.addEventListener?.("voiceschanged", onChange);
    setTimeout(finish, timeoutMs);
  });
}

function pickMatchingBrowserVoice(
  voices: SpeechSynthesisVoice[],
  preset: VoicePresetMeta,
  overrideUri: string,
  targetLangCode: string,
  defaultLangCode: string
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const target = targetLangCode.toLowerCase();
  const isDefaultLang = target === defaultLangCode.toLowerCase();

  if (!isDefaultLang) {
    const exactLangVoice = voices.find((v) => v.lang.toLowerCase().startsWith(target));
    if (exactLangVoice) return exactLangVoice;
  }

  if (overrideUri && overrideUri !== "auto") {
    const exact = voices.find((v) => v.voiceURI === overrideUri);
    if (exact && (isDefaultLang || exact.lang.toLowerCase().startsWith(target))) {
      return exact;
    }
  }

  const langVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(target));
  if (langVoices.length > 0) {
    for (const hint of preset.nameHints) {
      const match = langVoices.find((v) => v.name.toLowerCase().includes(hint));
      if (match) return match;
    }
    return langVoices[0];
  }

  for (const hint of preset.nameHints) {
    const match = voices.find((v) => v.name.toLowerCase().includes(hint));
    if (match) return match;
  }

  if (preset.langHint) {
    const byLang = voices.find((v) =>
      v.lang.toLowerCase().startsWith(preset.langHint!.toLowerCase())
    );
    if (byLang) return byLang;
  }

  return voices.find((v) => v.lang.toLowerCase().startsWith("en")) || voices[0] || null;
}

function splitIntoChunks(text: string, maxLen = 180): string[] {
  const sentences = text.match(/[^.!?।]+[.!?।]*\s*/g) || [text];
  const chunks: string[] = [];
  let current = "";
  for (const raw of sentences) {
    const part = raw.trim();
    if (!part) continue;
    if ((current + " " + part).trim().length <= maxLen) {
      current = (current + " " + part).trim();
    } else {
      if (current) chunks.push(current);
      if (part.length <= maxLen) {
        current = part;
      } else {
        const words = part.split(/\s+/);
        let sub = "";
        for (const w of words) {
          if ((sub + " " + w).trim().length <= maxLen) {
            sub = (sub + " " + w).trim();
          } else {
            if (sub) chunks.push(sub);
            sub = w;
          }
        }
        current = sub;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function speakWithBrowserFallback(
  cleaned: string,
  preset: VoicePresetMeta,
  langCode: string,
  defaultLangCode: string,
  overrideUri: string,
  runId: number,
  options: SpeakOptions
): Promise<boolean> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }
  const synth = window.speechSynthesis;
  const voices = await waitForBrowserVoices();
  if (runId !== activeRunId) return true;

  const langOpt = getVoiceLanguageOption(langCode);
  const chosenVoice = pickMatchingBrowserVoice(voices, preset, overrideUri, langOpt.code, defaultLangCode);

  synth.cancel();
  if (typeof synth.resume === "function") {
    try {
      synth.resume();
    } catch {
      // Ignore
    }
  }

  const chunks = splitIntoChunks(cleaned, 180);
  if (chunks.length === 0) return false;

  return new Promise((resolve) => {
    let idx = 0;
    let started = false;

    const speakNext = () => {
      if (runId !== activeRunId) {
        resolve(true);
        return;
      }
      if (idx >= chunks.length) {
        options.onEnd?.();
        resolve(true);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[idx]);
      idx += 1;
      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang || langOpt.bcp47;
      } else {
        utterance.lang = langOpt.bcp47;
      }
      utterance.rate = preset.rate;
      utterance.pitch = preset.pitch;
      utterance.onstart = () => {
        if (!started && runId === activeRunId) {
          started = true;
          options.onStart?.("browser");
        }
      };
      utterance.onend = () => {
        speakNext();
      };
      utterance.onerror = () => {
        if (runId === activeRunId) {
          options.onEnd?.();
        }
        resolve(started);
      };
      try {
        synth.speak(utterance);
      } catch {
        if (runId === activeRunId) options.onEnd?.();
        resolve(false);
      }
    };

    speakNext();
  });
}

/**
 * Speaks text using the user's single locked voice from Settings.
 * Priority: ElevenLabs API (if configured) → Gemini 3.8 Neural TTS → reliable browser speechSynthesis fallback.
 */
export async function speakWithNeuralVoice(options: SpeakOptions): Promise<TtsPlaybackProvider | null> {
  const cleaned = stripMarkdownForSpeech(options.text).slice(0, MAX_TTS_CHARS);
  if (!cleaned) return null;

  stopAllSpeech();
  const runId = activeRunId;

  const voiceId = options.voiceId || getStoredVoicePresetId();
  const preset = VOICE_PRESETS.find((p) => p.id === voiceId) || VOICE_PRESETS[0];
  const defaultLangCode = getStoredVoiceLanguage();
  const langCode = getVoiceLanguageOption(options.language || defaultLangCode).code;
  let overrideUri = options.deviceVoiceUri || "auto";
  if (!options.deviceVoiceUri) {
    try {
      overrideUri = localStorage.getItem(DEVICE_VOICE_KEY) || "auto";
    } catch {
      overrideUri = "auto";
    }
  }

  // Respect explicit user-selected OS/device voice override if chosen in Settings
  if (overrideUri && overrideUri !== "auto") {
    const ok = await speakWithBrowserFallback(
      cleaned,
      preset,
      langCode,
      defaultLangCode,
      overrideUri,
      runId,
      options
    );
    if (!ok && runId === activeRunId) {
      options.onError?.("Voice playback is not supported in this browser.");
      return null;
    }
    return "browser";
  }

  // Try neural TTS endpoint (/api/tts) first when signed in
  const currentUser = auth.currentUser;
  if (currentUser) {
    const controller = new AbortController();
    activeAbort = controller;
    try {
      const idToken = await currentUser.getIdToken();
      if (runId !== activeRunId) return null;

      const resp = await fetch(getTtsEndpoint(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          text: cleaned,
          voiceId: preset.id,
          language: langCode,
        }),
        signal: controller.signal,
      });

      if (runId !== activeRunId) return null;

      if (resp.ok) {
        const providerHeader = resp.headers.get("X-TTS-Provider");
        const provider: TtsPlaybackProvider =
          providerHeader === "elevenlabs" ? "elevenlabs" : "gemini-3.8-tts";
        const blob = await resp.blob();
        if (runId !== activeRunId) return null;

        if (blob.size > 200) {
          const objectUrl = URL.createObjectURL(blob);
          const audio = new Audio(objectUrl);
          audio.preload = "auto";
          activeAudio = audio;
          activeObjectUrl = objectUrl;

          const cleanup = () => {
            if (activeAudio === audio) {
              activeAudio = null;
            }
            if (activeObjectUrl === objectUrl) {
              URL.revokeObjectURL(objectUrl);
              activeObjectUrl = null;
            }
          };

          audio.onplay = () => {
            if (runId === activeRunId) {
              options.onStart?.(provider);
            }
          };
          audio.onended = () => {
            cleanup();
            if (runId === activeRunId) {
              options.onEnd?.();
            }
          };
          audio.onerror = () => {
            cleanup();
            if (runId === activeRunId) {
              void speakWithBrowserFallback(
                cleaned,
                preset,
                langCode,
                defaultLangCode,
                "auto",
                runId,
                options
              );
            }
          };

          await audio.play();
          return provider;
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        return null;
      }
      // Fall through cleanly to browser speechSynthesis
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
    }
  }

  if (runId !== activeRunId) return null;

  const ok = await speakWithBrowserFallback(
    cleaned,
    preset,
    langCode,
    defaultLangCode,
    "auto",
    runId,
    options
  );
  if (!ok && runId === activeRunId) {
    options.onError?.("Voice playback is unavailable in this browser.");
    return null;
  }
  return "browser";
}
