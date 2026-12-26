import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "relative overflow-hidden inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-[color,background-color,border-color,transform,box-shadow] duration-200 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  progress?: boolean;
  progressValue?: number;
  progressLabel?: React.ReactNode;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      progress = false,
      progressValue,
      progressLabel,
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    if (asChild) {
      return (
        <Slot className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props}>
          {children}
        </Slot>
      );
    }

    const clamped =
      typeof progressValue === "number"
        ? Math.max(0, Math.min(100, progressValue))
        : undefined;

    return (
      <button
        className={cn(
          buttonVariants({ variant, size }),
          progress && "cursor-progress opacity-95 disabled:opacity-95",
          className,
        )}
        ref={ref}
        disabled={disabled || progress}
        aria-busy={progress || undefined}
        {...props}
      >
        {progress && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
          >
            {clamped !== undefined ? (
              <span
                className="block h-full bg-current/15 transition-[width] duration-200 ease-out"
                style={{ width: `${clamped}%` }}
              />
            ) : (
              <span className="btn-progress-shimmer block h-full w-1/2 bg-gradient-to-r from-transparent via-current/20 to-transparent" />
            )}
            <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-current/20 overflow-hidden">
              {clamped !== undefined ? (
                <span
                  className="block h-full bg-current/80 transition-[width] duration-200 ease-out"
                  style={{ width: `${clamped}%` }}
                />
              ) : (
                <span className="btn-progress-shimmer block h-full w-1/2 bg-current/80" />
              )}
            </span>
          </span>
        )}
        <span className="relative z-10 inline-flex items-center justify-center gap-2">
          {progress && (
            <span
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-current/30 border-t-current animate-spin"
            />
          )}
          {progress && progressLabel !== undefined ? progressLabel : children}
        </span>
      </button>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
