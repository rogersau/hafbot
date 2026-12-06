import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";
import { CheckIcon } from "./icons";

const buttonVariants = cva(
  "admin-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold leading-none transition-colors disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        // `accent` is the historical name for the primary action in bottom
        // action bars. It stays as an alias so existing pages keep working.
        accent: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-border bg-transparent text-foreground hover:bg-raised",
        secondary: "border border-border bg-raised text-foreground hover:bg-muted",
        ghost: "text-muted-foreground hover:bg-raised hover:text-foreground",
        link: "text-accent underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 px-3.5 text-[13px]",
        sm: "h-7 px-2.5 text-[12.5px]",
        lg: "h-10 px-6 text-sm",
        icon: "h-8 w-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  success?: boolean;
  successLabel?: string;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      children,
      loading = false,
      loadingLabel,
      success = false,
      successLabel,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";
    const content = loading
      ? (loadingLabel ?? children)
      : success
        ? (successLabel ?? children)
        : children;
    return (
      <Comp
        className={cn("admin-button", buttonVariants({ variant, size, className }))}
        data-variant={variant ?? "default"}
        ref={ref}
        {...props}
      >
        {asChild ? (
          children
        ) : (
          <ButtonContent loading={loading} success={success}>
            {content}
          </ButtonContent>
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";

function ButtonContent({
  loading,
  success,
  children,
}: {
  loading: boolean;
  success: boolean;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-2" aria-live="polite">
      {loading ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : null}
      {!loading && success ? <CheckIcon className="h-3.5 w-3.5" /> : null}
      {children}
    </span>
  );
}

export { Button, buttonVariants };
