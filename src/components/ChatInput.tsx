import { useState, KeyboardEvent, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Plus,
  Brain,
  Mic,
  AudioWaveform,
  ArrowUp,
  Square,
  X,
  Image as ImageIcon,
  Pencil,
  Globe,
  Paperclip,
  Code2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useVoiceRecording } from "@/hooks/useVoiceRecording";
import { useToast } from "@/hooks/use-toast";
import { validateImageFile } from "@/lib/imageValidation";
import { getStoredVoiceLanguage, getVoiceLanguageOption } from "@/lib/voiceConfig";
import { unlockAudioPlayback } from "@/lib/ttsClient";
import {
  getMicrophonePermissionState,
  MIC_BLOCKED_HINT,
  MIC_DEVICE_HINT,
  requestMicrophonePermission,
  subscribeToMicrophonePermission,
  type MicPermissionState,
} from "@/lib/microphone";

export type ComposerMode = "default" | "think" | "image" | "code" | "write" | "search";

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

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

export interface ChatInputProps {
  onSend: (
    message: string | { text: string; image: string },
    options?: {
      think?: boolean;
      mode?: ComposerMode;
      fromVoice?: boolean;
      forceImage?: boolean;
      referenceImage?: string;
    }
  ) => void;
  disabled?: boolean;
  activeMode?: ComposerMode;
  onModeChange?: (mode: ComposerMode) => void;
  inputRef?: React.RefObject<HTMLInputElement>;
  onOpenVoiceAssistant?: () => void;
}

const MODE_META: Record<
  Exclude<ComposerMode, "default" | "think">,
  { label: string; placeholder: string; icon: React.ComponentType<{ className?: string }> }
> = {
  image: {
    label: "Create image",
    placeholder: "Describe the image to generate...",
    icon: ImageIcon,
  },
  code: {
    label: "Write code",
    placeholder: "Describe the app, script, or code to build...",
    icon: Code2,
  },
  write: {
    label: "Write or edit",
    placeholder: "Tell Liqueno what to write or edit...",
    icon: Pencil,
  },
  search: {
    label: "Web search",
    placeholder: "Search the web with Liqueno...",
    icon: Globe,
  },
};

const ChatInput = ({
  onSend,
  disabled,
  activeMode: controlledMode,
  onModeChange,
  inputRef: externalInputRef,
  onOpenVoiceAssistant,
}: ChatInputProps) => {
  const [input, setInput] = useState("");
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [thinkEnabled, setThinkEnabled] = useState(false);
  const [internalMode, setInternalMode] = useState<ComposerMode>("default");
  const [isListening, setIsListening] = useState(false);
  const [micDialogOpen, setMicDialogOpen] = useState(false);
  const [micPermission, setMicPermission] = useState<MicPermissionState>("prompt");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const usedVoiceInputRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fallbackInputRef = useRef<HTMLInputElement>(null);
  const inputRef = externalInputRef ?? fallbackInputRef;
  const { isRecording, audioBlob, toggleRecording, clearRecording } = useVoiceRecording();
  const { toast } = useToast();

  useEffect(() => {
    if (!micDialogOpen) return undefined;
    return subscribeToMicrophonePermission((state) => {
      setMicPermission(state);
    });
  }, [micDialogOpen]);

  const currentMode = controlledMode ?? internalMode;
  const setMode = (next: ComposerMode) => {
    if (onModeChange) {
      onModeChange(next);
    } else {
      setInternalMode(next);
    }
    if (next !== "default" && next !== "think") {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  useEffect(() => {
    if (audioBlob) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64Audio = reader.result as string;
        onSend(`[Voice Message: ${base64Audio.slice(0, 50)}...]`, {
          think: thinkEnabled,
          mode: currentMode,
          fromVoice: true,
        });
        clearRecording();
      };
      reader.readAsDataURL(audioBlob);
    }
  }, [audioBlob, onSend, clearRecording, thinkEnabled, currentMode]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = await validateImageFile(file);
    if (!validation.ok) {
      toast({ description: validation.reason, variant: "destructive" });
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setSelectedImage(reader.result as string);
      toast({ description: "Image attached" });
      inputRef.current?.focus();
    };
    reader.readAsDataURL(file);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const startInlineRecognition = async () => {
    const SpeechCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechCtor) {
      toggleRecording();
      return;
    }

    const perm = await requestMicrophonePermission();
    setMicPermission(perm);
    if (perm === "denied" || perm === "busy") {
      setMicDialogOpen(true);
      return;
    }
    if (perm === "unavailable") {
      setMicDialogOpen(false);
      toast({
        description: "No microphone detected on this device.",
        variant: "destructive",
      });
      return;
    }

    setMicDialogOpen(false);

    try {
      const recognition = new SpeechCtor();
      recognition.lang = getVoiceLanguageOption(getStoredVoiceLanguage()).bcp47;
      recognition.interimResults = true;
      recognition.continuous = false;

      const baseText = input.trim();

      recognition.onresult = (event) => {
        const parts: string[] = [];
        for (let i = 0; i < event.results.length; i++) {
          const piece = (event.results[i][0]?.transcript || "").trim();
          if (piece) parts.push(piece);
        }
        const transcript = parts.join(" ").replace(/\s+/g, " ").trim();
        if (transcript) {
          usedVoiceInputRef.current = true;
        }
        const combined = baseText ? `${baseText} ${transcript}`.trim() : transcript;
        setInput(combined);
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setMicPermission("denied");
          setMicDialogOpen(true);
        } else if (event.error !== "no-speech" && event.error !== "aborted") {
          toast({
            description: "Microphone access failed. Check browser permissions.",
            variant: "destructive",
          });
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        inputRef.current?.focus();
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      toggleRecording();
    }
  };

  const handleVoiceToggle = async () => {
    if (disabled) return;
    unlockAudioPlayback();

    const SpeechCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechCtor) {
      // Fallback to MediaRecorder if Web Speech API is unavailable
      toggleRecording();
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const currentState = await getMicrophonePermissionState();
    setMicPermission(currentState);
    if (currentState !== "granted") {
      setMicDialogOpen(true);
      return;
    }

    await startInlineRecognition();
  };

  const formatPromptWithMode = (rawText: string) => {
    const trimmed = rawText.trim();
    if (currentMode === "image" && !/^create\s+(an?\s+)?image/i.test(trimmed)) {
      return `Create an image or sticker: ${trimmed}`;
    }
    if (currentMode === "write" && !/^write|^edit|^help me write/i.test(trimmed)) {
      return `Write or edit: ${trimmed}`;
    }
    if (currentMode === "search" && !/^search/i.test(trimmed)) {
      return `Search the web for: ${trimmed}`;
    }
    return trimmed;
  };

  const handleSend = () => {
    if ((!input.trim() && !selectedImage) || disabled) return;

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }

    const fromVoice = usedVoiceInputRef.current;
    usedVoiceInputRef.current = false;
    if (fromVoice) {
      unlockAudioPlayback();
    }

    const effectiveMode: ComposerMode =
      currentMode !== "default" ? currentMode : thinkEnabled ? "think" : "default";

    if (selectedImage) {
      const text = input.trim()
        ? formatPromptWithMode(input)
        : "What's in this image?";
      onSend({ text, image: selectedImage }, { think: thinkEnabled, mode: effectiveMode, fromVoice });
      setSelectedImage(null);
    } else {
      onSend(formatPromptWithMode(input), { think: thinkEnabled, mode: effectiveMode, fromVoice });
    }

    setInput("");
    if (currentMode !== "default") {
      setMode("default");
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const hasContent = Boolean(input.trim() || selectedImage);
  const voiceActive = isListening || isRecording;
  const activeModeInfo =
    currentMode !== "default" && currentMode !== "think" ? MODE_META[currentMode] : null;
  const ActiveModeIcon = activeModeInfo?.icon;
  const placeholder = voiceActive
    ? "Listening..."
    : activeModeInfo?.placeholder ?? (thinkEnabled ? "Ask Liqueno (thinking mode)" : "Ask Liqueno");

  return (
    <div className="w-full max-w-2xl mx-auto">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />

      {(selectedImage || activeModeInfo) && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2 px-1">
          {selectedImage && (
            <div className="relative inline-block">
              <img
                src={selectedImage}
                alt="Attached preview"
                className="h-16 w-16 object-cover rounded-xl border border-border"
              />
              <button
                type="button"
                aria-label="Remove attached image"
                onClick={() => setSelectedImage(null)}
                className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center shadow"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {activeModeInfo && ActiveModeIcon && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 text-primary border border-primary/20 px-3 py-1 text-xs font-medium">
              <ActiveModeIcon className="h-3.5 w-3.5" />
              {activeModeInfo.label}
              <button
                type="button"
                aria-label="Clear mode"
                onClick={() => setMode("default")}
                className="ml-0.5 hover:opacity-70"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5 rounded-full border-0 md:border md:border-border/80 bg-muted/90 dark:bg-[#262a2b] md:bg-card md:dark:bg-[#242829] px-2.5 py-2 md:py-2 shadow-sm md:focus-within:border-ring/60 transition-colors">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled}
              aria-label="Add attachment or choose tool"
              className="h-10 w-10 md:h-9 md:w-9 shrink-0 rounded-full text-foreground/90 md:text-muted-foreground hover:text-foreground hover:bg-accent"
            >
              <Plus className="h-6 w-6 md:h-5 md:w-5 stroke-[1.75]" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
              <Paperclip className="mr-2 h-4 w-4" />
              Upload image
            </DropdownMenuItem>
            <DropdownMenuItem
              className="md:hidden"
              onClick={() => {
                setThinkEnabled((prev) => {
                  const next = !prev;
                  toast({
                    description: next
                      ? "Thinking mode enabled for deeper answers"
                      : "Thinking mode turned off",
                  });
                  return next;
                });
              }}
            >
              <Brain className="mr-2 h-4 w-4" />
              {thinkEnabled ? "Turn off Think mode" : "Think (deeper answers)"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setMode("image")}>
              <ImageIcon className="mr-2 h-4 w-4" />
              Create image
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setMode("code")}>
              <Code2 className="mr-2 h-4 w-4" />
              Write code
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setMode("search")}>
              <Globe className="mr-2 h-4 w-4" />
              Search the web
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => {
            const val = e.target.value;
            if (!val.trim()) usedVoiceInputRef.current = false;
            setInput(val);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          aria-label="Ask Liqueno"
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-base md:text-[15px] text-foreground placeholder:text-muted-foreground px-1.5 py-1.5"
        />

        {/* Inline Think button (desktop only; tucked in + menu on mobile to match mobile layout) */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-pressed={thinkEnabled}
          onClick={() => {
            setThinkEnabled((prev) => {
              const next = !prev;
              toast({
                description: next
                  ? "Thinking mode enabled for deeper answers"
                  : "Thinking mode turned off",
              });
              return next;
            });
          }}
          className={`hidden md:inline-flex h-9 shrink-0 rounded-full px-3 gap-1.5 text-sm font-medium transition-colors ${
            thinkEnabled
              ? "bg-blue-600/15 text-blue-500 hover:bg-blue-600/20 border border-blue-500/40"
              : "text-muted-foreground hover:text-foreground hover:bg-accent"
          }`}
        >
          <Brain className="h-4 w-4" />
          <span>Think</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={voiceActive ? "Stop voice input" : "Voice input"}
          onClick={handleVoiceToggle}
          className={`h-10 w-10 md:h-9 md:w-9 shrink-0 rounded-full transition-all ${
            voiceActive
              ? "bg-destructive text-destructive-foreground hover:bg-destructive/90 animate-pulse"
              : "text-foreground/90 md:text-muted-foreground hover:text-foreground hover:bg-accent"
          }`}
        >
          <Mic className="h-5 w-5 md:h-4 md:w-4" />
        </Button>

        <Button
          type="button"
          size="icon"
          disabled={disabled}
          aria-label={hasContent ? "Send message" : "Open voice assistant"}
          onClick={
            hasContent
              ? handleSend
              : onOpenVoiceAssistant ?? handleVoiceToggle
          }
          className={`h-10 w-10 md:h-9 md:w-9 shrink-0 rounded-full transition-all ${
            voiceActive && !hasContent && !onOpenVoiceAssistant
              ? "bg-destructive hover:bg-destructive/90 text-destructive-foreground animate-pulse"
              : "bg-blue-500 md:bg-blue-600 hover:bg-blue-600 md:hover:bg-blue-700 text-white"
          }`}
        >
          {hasContent ? (
            <ArrowUp className="h-5 w-5 md:h-4 md:w-4" />
          ) : voiceActive && !onOpenVoiceAssistant ? (
            <Square className="h-3.5 w-3.5 fill-current" />
          ) : (
            <AudioWaveform className="h-5 w-5 md:h-4 md:w-4" />
          )}
        </Button>
      </div>

      <Dialog open={micDialogOpen} onOpenChange={setMicDialogOpen}>
        <DialogContent className="w-[calc(100%-1.5rem)] max-w-sm rounded-2xl border-border bg-card p-5">
          <DialogHeader className="text-left space-y-1.5">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Mic className="h-4.5 w-4.5 text-blue-500 shrink-0" />
              {micPermission === "granted"
                ? "Microphone is ready"
                : micPermission === "denied"
                  ? "Turn on microphone in browser"
                  : micPermission === "busy"
                    ? "Microphone is busy"
                    : "Turn on microphone to talk?"}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {micPermission === "granted"
                ? "Microphone access is allowed. Tap below to start speaking your question."
                : micPermission === "denied"
                  ? `1. ${MIC_BLOCKED_HINT} 2. ${MIC_DEVICE_HINT}`
                  : micPermission === "busy"
                    ? "Another app is using your microphone right now. Close it and tap Retry."
                    : "Allow Liqueno to use your microphone so you can ask questions by voice and hear replies aloud."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full"
              onClick={() => setMicDialogOpen(false)}
            >
              Not now
            </Button>
            <Button
              type="button"
              size="sm"
              className="rounded-full gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
              onClick={() => void startInlineRecognition()}
            >
              <Mic className="h-3.5 w-3.5" />
              {micPermission === "granted"
                ? "Start Talking"
                : micPermission === "denied"
                  ? "I allowed it — Try again"
                  : micPermission === "busy"
                    ? "Retry"
                    : "Allow & Talk"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ChatInput;
