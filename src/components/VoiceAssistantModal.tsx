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
import {
  speakWithNeuralVoice,
  stopAllSpeech,
  unlockAudioPlayback,
  type TtsPlaybackProvider,
} from "@/lib/ttsClient";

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
  const [activeEngine, setActiveEngine] = useState<TtsPlaybackProvider | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [lastReplyText, setLastReplyText] = useState("");
  const [autoplayBlockedText, setAutoplayBlockedText] = useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = useState(true);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const lastSpokenCountRef = useRef<number>(assistantMessageCount);
  const awaitingReplyRef = useRef<boolean>(false);
  const wasThinkingRef = useRef<boolean>(false);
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

  const stopSpeaking = useCallback(() => {
    stopAllSpeech();
    setIsSynthesizing(false);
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

      const preset = presetOverride ?? activePreset;
      const fallbackLang = lastUserLangRef.current || defaultLangCode;
      const targetLangCode = forcedLangCode
        ? forcedLangCode
        : autoDetect
          ? detectLanguageCode(text, fallbackLang)
          : defaultLangCode;
      const targetOption = getVoiceLanguageOption(targetLangCode);

      if (autoDetect && !forcedLangCode) {
        setDetectedLangCode(targetOption.code);
      }

      if (force) {
        unlockAudioPlayback();
        setAutoplayBlockedText(null);
      }
      setIsSynthesizing(true);
      void speakWithNeuralVoice({
        text,
        voiceId: preset.id,
        language: targetOption.code,
        deviceVoiceUri,
        onStart: (provider) => {
          setAutoplayBlockedText(null);
          setIsSynthesizing(false);
          setActiveEngine(provider);
          setIsSpeaking(true);
        },
        onEnd: () => {
          setIsSynthesizing(false);
          setIsSpeaking(false);
        },
        onAutoplayBlocked: () => {
          setIsSynthesizing(false);
          setIsSpeaking(false);
          setAutoplayBlockedText(text);
        },
        onError: (msg) => {
          setIsSynthesizing(false);
          setIsSpeaking(false);
          if (force) {
            toast({ description: msg, variant: "destructive" });
          }
        },
      });
    },
    [activePreset, autoDetect, defaultLangCode, deviceVoiceUri, muted, toast]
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
      unlockAudioPlayback();
      finalTranscriptRef.current = "";
      setTranscript("");
      setAutoplayBlockedText(null);

      const langOpt = getVoiceLanguageOption(langOverride ?? listeningLangCode);

      try {
        const recognition = new SpeechCtor();
        recognition.lang = langOpt.bcp47;
        recognition.interimResults = true;
        recognition.continuous = false;

        recognition.onresult = (event) => {
          const parts: string[] = [];
          for (let i = 0; i < event.results.length; i++) {
            const piece = (event.results[i][0]?.transcript || "").trim();
            if (piece) parts.push(piece);
          }
          const cleaned = parts.join(" ").replace(/\s+/g, " ").trim();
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
            lastSpokenCountRef.current = assistantMessageCount;
            awaitingReplyRef.current = true;
            setLastReplyText("");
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
    [assistantMessageCount, autoDetect, defaultLangCode, listeningLangCode, onSendTranscript, stopListening, stopSpeaking, toast]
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
      awaitingReplyRef.current = false;
      wasThinkingRef.current = false;
      setTranscript("");
      setLastReplyText("");
      setAutoplayBlockedText(null);
      const timer = setTimeout(() => startListening(storedLang), 250);
      return () => clearTimeout(timer);
    }
    stopListening();
    stopSpeaking();
    awaitingReplyRef.current = false;
    wasThinkingRef.current = false;
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Speak new Liqueno assistant replies automatically in the detected/matching language
  useEffect(() => {
    if (!open) return;
    if (isThinking) {
      wasThinkingRef.current = true;
      return;
    }
    const cleanReply = latestAssistantMessage?.trim() || "";
    if (assistantMessageCount > lastSpokenCountRef.current && cleanReply) {
      lastSpokenCountRef.current = assistantMessageCount;
      awaitingReplyRef.current = false;
      wasThinkingRef.current = false;
      setLastReplyText(cleanReply);
      speakText(cleanReply);
    } else if (wasThinkingRef.current && awaitingReplyRef.current) {
      awaitingReplyRef.current = false;
      wasThinkingRef.current = false;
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
    ? `${activePreset.name} is speaking${detectedOption ? ` (${detectedOption.label})` : ""}${
        activeEngine === "elevenlabs"
          ? " · ElevenLabs"
          : activeEngine === "gemini-3.8-tts"
            ? " · Neural Voice"
            : ""
      }...`
    : isSynthesizing
      ? `Preparing ${activePreset.name}'s voice...`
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

          {autoplayBlockedText && (
            <Button
              type="button"
              size="sm"
              className="gap-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white"
              onClick={() => speakText(autoplayBlockedText, activePreset, true)}
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Tap to hear reply
            </Button>
          )}

          {lastReplyText && (
            <div className="w-full max-w-sm max-h-28 overflow-y-auto rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs text-muted-foreground leading-relaxed text-left">
              {lastReplyText}
            </div>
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
