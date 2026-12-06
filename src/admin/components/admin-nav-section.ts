import { createContext, useContext } from "react";

/**
 * Label of the sidebar section that owns the current route (for example
 * "Moderation"), published by the shell so page headers can show it as their
 * eyebrow. Pages rendered outside the shell see `null` and fall back.
 */
const AdminNavSectionContext = createContext<string | null>(null);

export const AdminNavSectionProvider = AdminNavSectionContext.Provider;

export function useAdminNavSection(): string | null {
  return useContext(AdminNavSectionContext);
}
