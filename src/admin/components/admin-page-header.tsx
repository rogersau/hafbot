import { lazy, Suspense, type ReactNode } from "react";
import type { AdminPermissionFeature } from "../../runtime/admin-types";
import { useAdminNavSection } from "./admin-nav-section";

const FeatureReadiness = lazy(() =>
  import("./feature-readiness").then((module) => ({ default: module.FeatureReadiness })),
);

export interface AdminPageHeaderProps {
  title: string;
  /** Overrides the sidebar section label shown above the title. */
  eyebrow?: string;
  description?: ReactNode;
  actions?: ReactNode;
  readinessFeature?: AdminPermissionFeature;
  selectedGuildId?: string;
  selectedWorkspaceId?: string;
  hasUnsavedChanges?: boolean;
}

export type AdminPageHeaderRenderer = (hasUnsavedChanges?: boolean) => ReactNode;

const FALLBACK_EYEBROW = "Guild administration";

/**
 * The standard page header: section eyebrow, page title, one-line description,
 * and the page's status and actions on the right. Every admin page renders its
 * title through this component so headings stay consistent. Page-level utility
 * actions (copy link, guide) live in the shell header, not here.
 */
export function AdminPageHeader({
  title,
  eyebrow,
  description,
  actions,
  readinessFeature,
  selectedGuildId = "",
  selectedWorkspaceId = "",
  hasUnsavedChanges = false,
}: AdminPageHeaderProps) {
  const navSection = useAdminNavSection();
  const eyebrowLabel = eyebrow ?? navSection ?? FALLBACK_EYEBROW;

  return (
    <header className="admin-page-header">
      <div className="admin-page-header-copy">
        <p className="admin-eyebrow">{eyebrowLabel}</p>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      <div className="admin-page-header-actions">
        {readinessFeature && selectedGuildId ? (
          <Suspense fallback={null}>
            <FeatureReadiness
              feature={readinessFeature}
              selectedGuildId={selectedGuildId}
              selectedWorkspaceId={selectedWorkspaceId}
              hasUnsavedChanges={hasUnsavedChanges}
            />
          </Suspense>
        ) : null}
        {actions}
      </div>
    </header>
  );
}
