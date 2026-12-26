import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface HoldToDeleteButtonProps {
  onConfirm: () => void;
  durationMs?: number;
  label?: string;
  holdingLabel?: string;
  variant?: "full" | "menu" | "icon";
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export const HoldToDeleteButton = ({
  onConfirm,
  durationMs = 950,
  label = "Hold to delete",
  holdingLabel = "Keep holding...",
  variant = "full",
  disabled = false,
  className,
  ariaLabel,
}: HoldToDeleteButtonProps) => {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const triggeredRef = useRef<boolean>(false);

  const stopHold = useCallback((reset = true) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    if (reset) setProgress(0);
  }, []);

  const tick = useCallback(
    (now: number) => {
      const elapsed = now - startTimeRef.current;
      const ratio = Math.min(1, elapsed / durationMs);
      setProgress(ratio);

      if (ratio >= 1) {
        if (!triggeredRef.current) {
          triggeredRef.current = true;
          try {
            if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
              navigator.vibrate(30);
            }
          } catch {
            // Ignore vibration failures
          }
          stopHold(true);
          onConfirm();
        }
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    },
    [durationMs, onConfirm, stopHold]
  );

  const startHold = useCallback(
    (e: React.SyntheticEvent) => {
      if (disabled) return;
      e.stopPropagation();
      if (e.type === "pointerdown" && "button" in e && (e as React.PointerEvent).button !== 0) {
        return;
      }
      triggeredRef.current = false;
      setHolding(true);
      startTimeRef.current = performance.now();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(tick);
    },
    [disabled, tick]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const pct = Math.round(progress * 100);
  const ringRadius = 9;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress);

  if (variant === "icon") {
    return (
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || label}
        title={label}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={startHold}
        onPointerUp={() => stopHold(true)}
        onPointerLeave={() => stopHold(true)}
        onPointerCancel={() => stopHold(true)}
        onBlur={() => stopHold(true)}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) startHold(e);
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") stopHold(true);
        }}
        className={cn(
          "relative h-6 w-6 flex items-center justify-center rounded-md select-none touch-none transition-transform duration-150",
          holding
            ? "scale-110 text-destructive bg-destructive/15"
            : "text-muted-foreground hover:text-destructive hover:bg-destructive/10",
          disabled && "opacity-50 pointer-events-none",
          className
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
        >
          <circle
            cx="12"
            cy="12"
            r={ringRadius}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray={ringCircumference}
            strokeDashoffset={ringOffset}
            className="text-destructive transition-[opacity] duration-100"
            style={{ opacity: holding || progress > 0 ? 1 : 0 }}
          />
        </svg>
        <Trash2 className="relative z-10 h-3.5 w-3.5" />
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel || label}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={startHold}
      onPointerUp={() => stopHold(true)}
      onPointerLeave={() => stopHold(true)}
      onPointerCancel={() => stopHold(true)}
      onBlur={() => stopHold(true)}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) startHold(e);
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") stopHold(true);
      }}
      className={cn(
        "relative overflow-hidden select-none touch-none inline-flex items-center justify-center gap-2 transition-[transform,colors,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive",
        variant === "full"
          ? "h-10 w-full rounded-md bg-destructive/15 border border-destructive/40 px-4 text-sm font-medium text-destructive hover:bg-destructive/20 active:scale-[0.985]"
          : "w-full justify-start rounded-sm px-2 py-1.5 text-sm text-destructive hover:bg-destructive/10",
        holding && "scale-[0.985]",
        disabled && "opacity-50 pointer-events-none",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 bg-destructive transition-[opacity] duration-100",
          variant === "full" ? "opacity-90" : "opacity-25"
        )}
        style={{
          width: `${pct}%`,
          opacity: holding || progress > 0 ? undefined : 0,
        }}
      />
      <span
        className={cn(
          "relative z-10 inline-flex items-center gap-2",
          variant === "full" && progress > 0.45 && "text-destructive-foreground"
        )}
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" />
        <span>{holding ? `${holdingLabel} ${pct}%` : label}</span>
      </span>
    </button>
  );
};

export default HoldToDeleteButton;
