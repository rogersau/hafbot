import type { ReactNode } from "react";

import { cn } from "../../lib/utils";

/**
 * A standalone empty-state box for a list or section that has no entries yet.
 *
 * Mirrors the house style used by `ResponsiveTable`'s empty message
 * (`rounded-xl border border-dashed border-border bg-raised/40 p-4 text-sm
 * text-muted-foreground`) so an empty list reads consistently whether it
 * lives inside a table or a SettingsBlock. Use `children` for richer
 * empty-state content (e.g. a hint plus a call to action).
 */
export function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "admin-empty-state rounded-xl border border-dashed border-border bg-raised/40 p-4 text-sm text-muted-foreground",
        className,
      )}
    >
      {children}
    </div>
  );
}
