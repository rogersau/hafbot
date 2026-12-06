import { Link } from "@tanstack/react-router";
import { useRef } from "react";

import { cn } from "../lib/utils";
import { useAdminFeedback } from "./admin-feedback-dialog";
import {
  ChevronDownIcon,
  LogOutIcon,
  MessagesSquareIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  SparklesIcon,
  UserIcon,
} from "./ui/icons";

export function BrandMark() {
  return (
    <span className="admin-brand-mark">
      <img src="/logo.png" alt="" aria-hidden="true" />
    </span>
  );
}

export function AdminShellSearchTrigger({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      className="admin-shell-search"
      aria-label="Open command palette"
      data-command-palette-trigger="true"
      onClick={onOpen}
    >
      <SearchIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="truncate">Search features</span>
      <kbd>⌘K</kbd>
    </button>
  );
}

const ACCOUNT_MENU_ITEM =
  "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-raised";

/**
 * Sidebar footer: the signed-in administrator and their account menu.
 */
export function AdminShellAccountMenu({
  userProfile,
  billingHref,
  profileHref,
  showBilling,
  signOutAction,
  open,
  collapsed,
  onToggle,
  onClose,
}: {
  userProfile: { name: string; image: string };
  billingHref: string;
  profileHref: string;
  showBilling: boolean;
  signOutAction: string;
  open: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const accountMenuId = "admin-account-menu";
  const userName = userProfile.name.trim() || "Admin User";
  const userImage = userProfile.image.trim();
  const openFeedback = useAdminFeedback();
  const accountMenuTriggerRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="min-w-0 flex-1">
      <button
        ref={accountMenuTriggerRef}
        type="button"
        className={cn("admin-account-trigger w-full", collapsed && "lg:justify-center")}
        aria-haspopup="menu"
        aria-label={`Open account menu for ${userName}`}
        aria-expanded={open}
        aria-controls={open ? accountMenuId : undefined}
        onClick={onToggle}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-soft text-accent">
          {userImage ? (
            <img src={userImage} alt={userName} className="h-full w-full object-cover" />
          ) : (
            <UserIcon className="h-4 w-4" />
          )}
        </span>
        <span className={cn("min-w-0 flex-1 leading-tight", collapsed && "lg:hidden")}>
          <span className="block truncate text-[13px] font-semibold">{userName}</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">Guild admin</span>
        </span>
        <ChevronDownIcon
          className={cn("h-3.5 w-3.5 text-muted-foreground", collapsed && "lg:hidden")}
        />
      </button>
      <div hidden={!open}>
        {open ? (
          <button
            type="button"
            aria-label="Close account menu"
            className="fixed inset-0 z-40 bg-transparent"
            onClick={onClose}
          />
        ) : null}
        <div
          id={accountMenuId}
          role="menu"
          className={cn("admin-account-menu", collapsed && "is-collapsed")}
        >
          <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Account
          </div>
          <Link to={profileHref} role="menuitem" className={ACCOUNT_MENU_ITEM} onClick={onClose}>
            <SettingsIcon className="h-4 w-4 text-muted-foreground" />
            Profile
          </Link>
          {showBilling ? (
            <Link to={billingHref} role="menuitem" className={ACCOUNT_MENU_ITEM} onClick={onClose}>
              <ShieldIcon className="h-4 w-4 text-muted-foreground" />
              Billing
            </Link>
          ) : null}
          {openFeedback ? (
            <button
              type="button"
              role="menuitem"
              className={ACCOUNT_MENU_ITEM}
              onClick={() => {
                onClose();
                openFeedback({ returnFocus: accountMenuTriggerRef.current });
              }}
            >
              Send feedback
            </button>
          ) : null}
          <a
            href="/changelog"
            target="_blank"
            rel="noopener noreferrer"
            role="menuitem"
            className={ACCOUNT_MENU_ITEM}
            onClick={onClose}
          >
            <SparklesIcon className="h-4 w-4 text-muted-foreground" />
            What's New
          </a>
          <a
            href="https://discord.gg/HpRPkdm6dv"
            target="_blank"
            rel="noopener noreferrer"
            role="menuitem"
            className={ACCOUNT_MENU_ITEM}
            onClick={onClose}
          >
            <MessagesSquareIcon className="h-4 w-4 text-muted-foreground" />
            Support
          </a>
          <div className="my-1 h-px bg-border" />
          <form method="post" action={signOutAction}>
            <button
              type="submit"
              role="menuitem"
              className={cn(ACCOUNT_MENU_ITEM, "text-destructive")}
            >
              <LogOutIcon className="h-4 w-4" />
              Sign out
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
