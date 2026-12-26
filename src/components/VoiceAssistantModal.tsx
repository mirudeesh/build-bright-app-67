import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Square,
  Play,
  AudioWaveform,
  Globe,
  Settings as SettingsIcon,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import {
  detectLanguageCode,
  DEVICE_VOICE_KEY,
  getStoredVoiceAutoDetect,
  getStoredVoiceLanguage,
  getStoredVoicePresetId,
  getVoiceLanguageOption,
  VOICE_LANGUAGES,
  VOICE_PRESETS,
  type VoicePresetMeta,
} from "@/lib/voiceConfig";

export type VoicePreset = VoicePresetMeta;
export { VOICE_PRESETS };

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceAssistantModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSendTranscript: (text: string) => void;
  latestAssistantMessage?: string;
  assistantMessageCount: number;
  isThinking: boolean;
}

function pickMatchingVoice(
  voices: SpeechSynthesisVoice[],
  preset: VoicePresetMeta,
  overrideUri: string,
  targetLangCode: string,
  defaultLangCode: string
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const target = targetLangCode.toLowerCase();
  const isDefaultLang = target === defaultLangCode.toLowerCase();

  // If speaking in a detected non-default language, pick a native TTS voice for THAT language first
  if (!isDefaultLang) {
    const exactLangVoice = voices.find((v) => v.lang.toLowerCase().startsWith(target));
    if (exactLangVoice) return exactLangVoice;
  }

  // Respect explicit device voice override when matching the default language
  if (overrideUri && overrideUri !== "auto") {
    const exact = voices.find((v) => v.voiceURI === overrideUri);
    if (exact && (isDefaultLang || exact.lang.toLowerCase().startsWith(target))) {
      return exact;
    }
  }

  // Try exact target language match + preset name hints
  const langVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(target));
  if (langVoices.length > 0) {
    for (const hint of preset.nameHints) {
      const match = langVoices.find((v) => v.name.toLowerCase().includes(hint));
      if (match) return match;
    }
    return langVoices[0];
  }

  // Preset name hints fallback (primarily English presets)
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

  const anyEnglish = voices.find((v) => v.lang.toLowerCase().startsWith("en"));
  return anyEnglish || voices[0] || null;
}

function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " code snippet ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#>*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const VoiceAssistantModal = ({
  open,
  onOpenChange,
  onSendTranscript,
  latestAssistantMessage,
  assistantMessageCount,
  isThinking,
}: VoiceAssistantModalProps) => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [selectedPresetId, setSelectedPresetId] = useState<string>(getStoredVoicePresetId);
  const [defaultLangCode, setDefaultLangCode] = useState<string>(getStoredVoiceLanguage);
  const [listeningLangCode, setListeningLangCode] = useState<string>(getStoredVoiceLanguage);
  const [autoDetect, setAutoDetect] = useState<boolean>(getStoredVoiceAutoDetect);
  const [detectedLangCode, setDetectedLangCode] = useState<string | null>(null);
  const [deviceVoiceUri, setDeviceVoiceUri] = useState<string>(() => {
    try {
      return localStorage.getItem(DEVICE_VOICE_KEY) || "auto";
    } catch {
      return "auto";
    }
  });
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [speechSupported, setSpeechSupported] = useState(true);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const lastSpokenCountRef = useRef<number>(assistantMessageCount);
  const finalTranscriptRef = useRef<string>("");
  const lastUserLangRef = useRef<string>(defaultLangCode);

  const activePreset = useMemo(
    () => VOICE_PRESETS.find((p) => p.id === selectedPresetId) || VOICE_PRESETS[0],
    [selectedPresetId]
  );

  const activeDefaultLang = useMemo(
    () => getVoiceLanguageOption(defaultLangCode),
    [defaultLangCode]
  );

  const activeListeningLang = useMemo(
    () => getVoiceLanguageOption(listeningLangCode),
    [listeningLangCode]
  );

  // Load available browser TTS voices
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) setVoices(list);
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  const speakText = useCallback(
    (
      text: string,
      presetOverride?: VoicePresetMeta,
      force = false,
      forcedLangCode?: string
    ) => {
      if ((muted && !force) || !text.trim()) return;
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        if (force) {
          toast({
            description: "Voice playback is not supported in this browser.",
            variant: "destructive",
          });
        }
        return;
      }

      const preset = presetOverride ?? activePreset;
      const cleaned = stripMarkdown(text).slice(0, 600);
      if (!cleaned) return;

      const fallbackLang = lastUserLangRef.current || defaultLangCode;
      const targetLangCode = forcedLangCode
        ? forcedLangCode
        : autoDetect
          ? detectLanguageCode(cleaned, fallbackLang)
          : defaultLangCode;
      const targetOption = getVoiceLanguageOption(targetLangCode);

      if (autoDetect && !forcedLangCode) {
        setDetectedLangCode(targetOption.code);
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      const chosenVoice = pickMatchingVoice(
        voices,
        preset,
        deviceVoiceUri,
        targetOption.code,
        defaultLangCode
      );
      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang || targetOption.bcp47;
      } else {
        utterance.lang = targetOption.bcp47;
      }
      utterance.rate = preset.rate;
      utterance.pitch = preset.pitch;

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);

      window.speechSynthesis.speak(utterance);
    },
    [activePreset, autoDetect, defaultLangCode, deviceVoiceUri, muted, toast, voices]
  );

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(
    (langOverride?: string) => {
      const SpeechCtor =
        typeof window !== "undefined"
          ? (window as Window & {
              SpeechRecognition?: new () => SpeechRecognitionLike;
              webkitSpeechRecognition?: new () => SpeechRecognitionLike;
            }).SpeechRecognition ||
            (window as Window & {
              webkitSpeechRecognition?: new () => SpeechRecognitionLike;
            }).webkitSpeechRecognition
          : undefined;

      if (!SpeechCtor) {
        setSpeechSupported(false);
        toast({
          description: "Voice recognition isn't supported in this browser. Try Chrome or Edge.",
          variant: "destructive",
        });
        return;
      }

      stopSpeaking();
      stopListening();
      finalTranscriptRef.current = "";
      setTranscript("");

      const langOpt = getVoiceLanguageOption(langOverride ?? listeningLangCode);

      try {
        const recognition = new SpeechCtor();
        recognition.lang = langOpt.bcp47;
        recognition.interimResults = true;
        recognition.continuous = false;

        recognition.onresult = (event) => {
          let combined = "";
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0]?.transcript || "";
          }
          const cleaned = combined.trim();
          finalTranscriptRef.current = cleaned;
          setTranscript(cleaned);

          if (autoDetect && cleaned) {
            const detected = detectLanguageCode(cleaned, langOpt.code);
            lastUserLangRef.current = detected;
            setDetectedLangCode(detected);
          }
        };

        recognition.onerror = (event) => {
          setIsListening(false);
          if (event.error === "not-allowed") {
            toast({
              description: "Microphone permission blocked. Allow mic access in your browser.",
              variant: "destructive",
            });
          }
        };

        recognition.onend = () => {
          setIsListening(false);
          recognitionRef.current = null;
          const spoken = finalTranscriptRef.current.trim();
          if (spoken) {
            const finalLang = autoDetect
              ? detectLanguageCode(spoken, langOpt.code)
              : defaultLangCode;
            lastUserLangRef.current = finalLang;
            setDetectedLangCode(finalLang);
            onSendTranscript(spoken);
          }
        };

        recognitionRef.current = recognition;
        setIsListening(true);
        recognition.start();
      } catch {
        setIsListening(false);
      }
    },
    [autoDetect, defaultLangCode, listeningLangCode, onSendTranscript, stopListening, stopSpeaking, toast]
  );

  // Sync latest Settings preferences and start listening whenever modal opens
  useEffect(() => {
    if (open) {
      const storedLang = getStoredVoiceLanguage();
      const storedPreset = getStoredVoicePresetId();
      const storedAuto = getStoredVoiceAutoDetect();
      let storedOverride = "auto";
      try {
        storedOverride = localStorage.getItem(DEVICE_VOICE_KEY) || "auto";
      } catch {
        storedOverride = "auto";
      }
      setDefaultLangCode(storedLang);
      setListeningLangCode(storedLang);
      setSelectedPresetId(storedPreset);
      setDeviceVoiceUri(storedOverride);
      setAutoDetect(storedAuto);
      setDetectedLangCode(null);
      lastUserLangRef.current = storedLang;
      lastSpokenCountRef.current = assistantMessageCount;
      setTranscript("");
      const timer = setTimeout(() => startListening(storedLang), 250);
      return () => clearTimeout(timer);
    }
    stopListening();
    stopSpeaking();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Speak new Liqueno assistant replies automatically in the detected/matching language
  useEffect(() => {
    if (!open || isThinking) return;
    if (assistantMessageCount > lastSpokenCountRef.current && latestAssistantMessage) {
      lastSpokenCountRef.current = assistantMessageCount;
      speakText(latestAssistantMessage);
    }
  }, [open, isThinking, assistantMessageCount, latestAssistantMessage, speakText]);

  const handleListeningLanguageChange = (code: string) => {
    setListeningLangCode(code);
    lastUserLangRef.current = code;
    setDetectedLangCode(code);
    if (isListening) {
      startListening(code);
    }
  };

  const detectedOption = detectedLangCode ? getVoiceLanguageOption(detectedLangCode) : null;

  const statusLabel = isSpeaking
    ? `${activePreset.name} is speaking${detectedOption ? ` (${detectedOption.label})` : ""}...`
    : isThinking
      ? "Thinking..."
      : isListening
        ? `Listening (${activeListeningLang.label}${autoDetect ? " · Auto-detect" : ""})...`
        : speechSupported
          ? "Tap the mic to speak"
          : "Speech input unavailable in this browser";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader className="text-center sm:text-center">
          <DialogTitle className="flex items-center justify-center gap-2 text-lg">
            <AudioWaveform className="h-5 w-5 text-blue-500" />
            Liqueno Voice Assistant
          </DialogTitle>
          <DialogDescription>{statusLabel}</DialogDescription>
        </DialogHeader>

        {/* Animated orb */}
        <div className="flex flex-col items-center justify-center py-3 gap-3">
          <button
            type="button"
            onClick={
              isSpeaking
                ? stopSpeaking
                : isListening
                  ? stopListening
                  : () => startListening()
            }
            aria-label={isSpeaking ? "Stop speaking" : isListening ? "Stop listening" : "Start listening"}
            className={`relative h-28 w-28 rounded-full bg-gradient-to-br ${activePreset.accent} shadow-lg flex items-center justify-center transition-transform hover:scale-105 active:scale-95 ${
              isListening || isSpeaking ? "animate-pulse" : ""
            }`}
          >
            {(isListening || isSpeaking) && (
              <span
                className={`absolute -inset-2 rounded-full bg-gradient-to-br ${activePreset.accent} opacity-35 blur-md`}
              />
            )}
            <span className="relative text-white">
              {isSpeaking ? (
                <Square className="h-9 w-9 fill-current" />
              ) : isListening ? (
                <Mic className="h-10 w-10" />
              ) : (
                <AudioWaveform className="h-10 w-10" />
              )}
            </span>
          </button>

          {/* Compact spoken language + auto-detect indicator */}
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-muted-foreground" />
              <Select value={listeningLangCode} onValueChange={handleListeningLanguageChange}>
                <SelectTrigger className="h-7 text-xs w-[145px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {VOICE_LANGUAGES.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.label} {lang.code !== "en" ? `(${lang.nativeLabel})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {autoDetect && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 font-medium">
                {detectedOption && detectedOption.code !== activeDefaultLang.code
                  ? `Detected: ${detectedOption.label}`
                  : `Auto-detect · Default ${activeDefaultLang.label}`}
              </span>
            )}
          </div>

          {transcript ? (
            <p className="text-sm text-center text-foreground max-w-sm px-3 py-2 rounded-lg bg-muted/60">
              &ldquo;{transcript}&rdquo;
            </p>
          ) : (
            <p className="text-xs text-muted-foreground text-center">
              {isListening
                ? `Speak in ${activeListeningLang.label} or switch language above — replies speak back in the same language.`
                : `Selected voice: ${activePreset.name} · Default language: ${activeDefaultLang.label}`}
            </p>
          )}
        </div>

        {/* Locked voice indicator (change only in Settings) */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`h-7 w-7 shrink-0 rounded-full bg-gradient-to-br ${activePreset.accent}`}
            />
            <div className="min-w-0">
              <div className="text-sm font-medium leading-tight truncate">
                {activePreset.name}
              </div>
              <div className="text-[11px] text-muted-foreground truncate">
                {activePreset.description}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs gap-1"
              onClick={() =>
                speakText(
                  `Hi! I'm ${activePreset.name}, your Liqueno voice assistant.`,
                  activePreset,
                  true,
                  defaultLangCode
                )
              }
            >
              <Play className="h-3 w-3" />
              Test
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs gap-1"
              onClick={() => {
                onOpenChange(false);
                navigate("/settings");
              }}
            >
              <SettingsIcon className="h-3 w-3" />
              Settings
            </Button>
          </div>
        </div>

        {/* Bottom controls */}
        <div className="flex items-center justify-center gap-3 pt-2">
          <Button
            type="button"
            variant={isListening ? "destructive" : "default"}
            size="icon"
            className="h-11 w-11 rounded-full"
            onClick={isListening ? stopListening : () => startListening()}
            aria-label={isListening ? "Stop mic" : "Start mic"}
          >
            {isListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-11 w-11 rounded-full"
            onClick={() => {
              if (!muted) stopSpeaking();
              setMuted((prev) => !prev);
            }}
            aria-label={muted ? "Unmute voice replies" : "Mute voice replies"}
          >
            {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-11 w-11 rounded-full"
            onClick={() => onOpenChange(false)}
            aria-label="Close voice assistant"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default VoiceAssistantModal;
