import { useRef, useState } from "react";
import { Image as ImageIcon, Pencil, Globe, Code2 } from "lucide-react";
import ChatInput, { ComposerMode } from "@/components/ChatInput";

interface WelcomeScreenProps {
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
  onOpenVoiceAssistant?: () => void;
  activeMode?: ComposerMode;
  onModeChange?: (mode: ComposerMode) => void;
}

const WelcomeScreen = ({
  onSend,
  disabled,
  onOpenVoiceAssistant,
  activeMode: controlledMode,
  onModeChange,
}: WelcomeScreenProps) => {
  const [internalMode, setInternalMode] = useState<ComposerMode>("default");
  const activeMode = controlledMode ?? internalMode;
  const setActiveMode = (mode: ComposerMode) => {
    setInternalMode(mode);
    onModeChange?.(mode);
  };
  const inputRef = useRef<HTMLInputElement>(null);

  const mobileActions: Array<{
    mode: Exclude<ComposerMode, "default" | "think">;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
  }> = [
    {
      mode: "image",
      icon: ImageIcon,
      label: "Create an image or sticker",
    },
    {
      mode: "code",
      icon: Code2,
      label: "Write code",
    },
    {
      mode: "write",
      icon: Pencil,
      label: "Write or edit",
    },
  ];

  const desktopActions: Array<{
    mode: Exclude<ComposerMode, "default" | "think">;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
  }> = [
    ...mobileActions,
    {
      mode: "search",
      icon: Globe,
      label: "Search the web",
    },
  ];

  const handleActionClick = (mode: Exclude<ComposerMode, "default" | "think">) => {
    setActiveMode(mode);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <div className="flex flex-col justify-end md:items-center md:justify-center min-h-[calc(100dvh-76px)] md:min-h-[calc(100dvh-140px)] pb-[max(1rem,env(safe-area-inset-bottom))] md:pb-0 md:px-4">
      <div className="w-full max-w-2xl flex flex-col gap-4 md:gap-6">
        {/* Desktop heading (kept from original layout) */}
        <h2 className="hidden md:block text-3xl font-medium text-foreground text-center tracking-tight">
          What&apos;s on your mind today?
        </h2>

        {/* Mobile quick actions positioned ABOVE the pill composer */}
        <div className="flex md:hidden flex-col items-start gap-2 px-1">
          {mobileActions.map((action) => {
            const Icon = action.icon;
            const isSelected = activeMode === action.mode;
            return (
              <button
                key={action.mode}
                type="button"
                onClick={() => handleActionClick(action.mode)}
                className={`flex items-center gap-4 w-full rounded-2xl px-2 py-2.5 text-[17px] transition-colors text-left ${
                  isSelected
                    ? "bg-accent text-foreground font-medium"
                    : "text-foreground/90 hover:bg-accent/50"
                }`}
              >
                <Icon className="h-6 w-6 shrink-0 stroke-[1.75]" />
                <span>{action.label}</span>
              </button>
            );
          })}
        </div>

        <ChatInput
          onSend={onSend}
          disabled={disabled}
          activeMode={activeMode}
          onModeChange={setActiveMode}
          inputRef={inputRef}
          onOpenVoiceAssistant={onOpenVoiceAssistant}
        />

        {/* Desktop quick actions positioned BELOW the pill composer (original layout) */}
        <div className="hidden md:flex flex-col items-start gap-1 pt-1 pl-2">
          {desktopActions.map((action) => {
            const Icon = action.icon;
            const isSelected = activeMode === action.mode;
            return (
              <button
                key={action.mode}
                type="button"
                onClick={() => handleActionClick(action.mode)}
                className={`flex items-center gap-3 w-full max-w-xs rounded-xl px-3 py-2.5 text-sm transition-colors text-left ${
                  isSelected
                    ? "bg-accent text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent/60"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{action.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default WelcomeScreen;
