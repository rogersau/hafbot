import { type RefObject, type ReactNode } from "react";

import { getAdminGuideUrl } from "../dashboard-routes";
import { copyTextToClipboard } from "../lib/clipboard";
import { reportDashboardMilestone } from "../lib/product-analytics";
import type { AdminPageMetadata } from "../routes/context";
import { useToast } from "./toast";
import { Button } from "./ui/button";
import { BookOpenIcon, Link2Icon, MenuIcon } from "./ui/icons";

/**
 * Top bar: the mobile navigation trigger, the open-page tabs (which double as
 * the breadcrumb), and the guide link for the current page.
 */
export function AdminShellHeader({
  currentPath,
  pageMetadata,
  selectedGuildId = "",
  selectedWorkspaceId = "",
  onOpenMobileNavigation,
  mobileNavigationTriggerRef,
  children,
}: {
  currentPath: string;
  pageMetadata: AdminPageMetadata;
  selectedGuildId?: string;
  selectedWorkspaceId?: string;
  onOpenMobileNavigation: () => void;
  mobileNavigationTriggerRef?: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  const guideUrl = getAdminGuideUrl(currentPath);

  return (
    <header className="admin-shell-header" aria-label={`${pageMetadata.title} controls`}>
      <Button
        ref={mobileNavigationTriggerRef}
        type="button"
        variant="outline"
        size="icon"
        className="lg:hidden"
        aria-label="Open navigation menu"
        onClick={onOpenMobileNavigation}
      >
        <MenuIcon className="h-4 w-4" />
      </Button>
      {children}
      <div className="ml-auto flex items-center gap-1">
        <CopyPageLinkButton />
        <ViewGuideLink
          guideUrl={guideUrl}
          selectedGuildId={selectedGuildId}
          selectedWorkspaceId={selectedWorkspaceId}
        />
      </div>
    </header>
  );
}

function CopyPageLinkButton() {
  const toast = useToast();

  async function copyPageLink() {
    try {
      await copyTextToClipboard(window.location.href);
      toast.success("Page link copied.");
    } catch {
      toast.error("Could not copy the page link.");
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={() => void copyPageLink()}
      aria-label="Copy page link"
      title="Copy page link"
    >
      <Link2Icon className="h-4 w-4" />
    </Button>
  );
}

function ViewGuideLink({
  guideUrl,
  selectedGuildId,
  selectedWorkspaceId,
}: {
  guideUrl: string;
  selectedGuildId: string;
  selectedWorkspaceId: string;
}) {
  return (
    <Button asChild variant="ghost" size="sm">
      <a
        href={guideUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="View guide"
        title="View guide"
        onClick={() => {
          void reportDashboardMilestone({
            guildId: selectedGuildId,
            workspaceId: selectedWorkspaceId,
            action: "help_opened",
          }).catch(() => undefined);
        }}
      >
        <BookOpenIcon className="h-4 w-4" />
        <span className="hidden sm:inline">View guide</span>
      </a>
    </Button>
  );
}
