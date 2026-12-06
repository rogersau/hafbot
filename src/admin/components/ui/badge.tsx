import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva(
  "admin-badge inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold leading-5",
  {
    variants: {
      variant: {
        default: "border-border bg-raised text-muted-foreground",
        success: "border-transparent bg-success/15 text-success",
        warning: "border-transparent bg-warning/15 text-warning",
        danger: "border-transparent bg-destructive/15 text-destructive",
        info: "border-transparent bg-info/15 text-info",
        accent: "border-transparent bg-accent-soft text-accent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span
      className={cn("admin-badge", badgeVariants({ variant, className }))}
      data-variant={variant ?? "default"}
      {...props}
    />
  );
}

export type StatusDotVariant = "success" | "warning" | "danger" | "default";

const STATUS_DOT_TONES: Record<StatusDotVariant, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  default: "bg-muted-foreground",
};

export function StatusDot({
  variant = "default",
  pulse = false,
  className,
}: {
  variant?: StatusDotVariant;
  pulse?: boolean;
  className?: string;
}) {
  const tone = STATUS_DOT_TONES[variant];
  return (
    <span className={cn("relative inline-flex h-2 w-2", className)} aria-hidden="true">
      {pulse ? (
        <span
          className={cn(
            "absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
            tone,
          )}
        />
      ) : null}
      <span className={cn("relative inline-flex h-2 w-2 rounded-full", tone)} />
    </span>
  );
}

export { badgeVariants };
