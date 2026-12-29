import { useEffect, useState } from "react";
import { Check, ChevronDown, Cpu, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AI_MODEL_KEY,
  ENABLED_MODELS_KEY,
  getEnabledModels,
  getModelOption,
  getStoredModelId,
  MODELS_CHANGED_EVENT,
  setStoredModelId,
  type LiquenoModelId,
  type LiquenoModelOption,
} from "@/lib/modelConfig";
import { useToast } from "@/hooks/use-toast";

interface ChatModelPickerProps {
  onManageModels: () => void;
}

const ChatModelPicker = ({ onManageModels }: ChatModelPickerProps) => {
  const { toast } = useToast();
  const [selectedId, setSelectedId] = useState<LiquenoModelId>(getStoredModelId);
  const [enabledModels, setEnabledModels] = useState<LiquenoModelOption[]>(getEnabledModels);

  useEffect(() => {
    const sync = () => {
      setEnabledModels(getEnabledModels());
      setSelectedId(getStoredModelId());
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === AI_MODEL_KEY || e.key === ENABLED_MODELS_KEY) sync();
    };
    window.addEventListener(MODELS_CHANGED_EVENT, sync);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(MODELS_CHANGED_EVENT, sync);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const activeModel =
    enabledModels.find((m) => m.id === selectedId) ||
    enabledModels[0] ||
    getModelOption(selectedId);

  const handleSelect = (model: LiquenoModelOption) => {
    setSelectedId(model.id);
    setStoredModelId(model.id);
    toast({
      description: model.limited
        ? `Switched to ${model.name} (Limited — auto-falls back to Super VL if restricted).`
        : `Switched to ${model.name}.`,
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Switch AI model"
          title={`Model: ${activeModel.name}`}
          className="h-9 rounded-full gap-1.5 px-2.5 md:px-3 text-muted-foreground hover:text-foreground border border-border/60 bg-muted/40 max-w-[165px]"
        >
          <Cpu className="h-3.5 w-3.5 shrink-0" />
          <span className="text-xs font-medium truncate">{activeModel.shortName}</span>
          {activeModel.limited && (
            <span className="hidden sm:inline-block h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" />
          )}
          <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Choose AI model
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {enabledModels.map((model) => {
          const isActive = model.id === activeModel.id;
          return (
            <DropdownMenuItem
              key={model.id}
              onClick={() => handleSelect(model)}
              className="flex items-start gap-2 py-2 cursor-pointer"
            >
              <Check
                className={`h-4 w-4 mt-0.5 shrink-0 ${
                  isActive ? "opacity-100 text-primary" : "opacity-0"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium truncate">{model.name}</span>
                  {model.limited && (
                    <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                      Limited
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2">
                  {model.description}
                </p>
              </div>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onManageModels} className="gap-2 text-xs cursor-pointer">
          <Settings2 className="h-3.5 w-3.5" />
          Manage or remove models in Settings
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default ChatModelPicker;
