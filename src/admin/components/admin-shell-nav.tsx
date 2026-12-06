import {
  useState,
  type AnchorHTMLAttributes,
  type ComponentProps,
  type MouseEventHandler,
  type ReactNode,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import { AdminSessionProvider, useAdminSession, useAdminSessionState } from "../lib/admin-session";

import {
  ADMIN_DASHBOARD_ROUTES,
  getPaidAdminFeature,
  type AdminDashboardPath,
} from "../dashboard-routes";
import { cn } from "../lib/utils";
import {
  buildPlayerLinkPlatformHref,
  buildReactionRulesTabHref,
  buildTicketsTabHref,
  getPlayerLinkPlatformFromSearch,
  getReactionRulesTabFromSearch,
  getTicketsTabFromSearch,
} from "../lib/admin-route-state";
import { ADMIN_FEATURE_ICONS } from "./admin-feature-icons";
import { BanIcon, ChevronDownIcon, CircleIcon, LockIcon, RadioIcon } from "./ui/icons";
import type { GuildEntitlementTier } from "../../types";
import {
  ADMIN_NAV_SECTION_STORAGE_KEY,
  DEFAULT_ADMIN_NAV_SECTION_PREFERENCES,
  writeAdminNavSectionPreferences,
  type AdminNavSectionLabel,
} from "../lib/admin-nav-section-preferences";

const SETTINGS_ROUTES = [
  { path: "/admin/profile", label: "Profile" },
  { path: "/admin/troubleshooting", label: "Troubleshooting" },
] as const;
const REACTION_RULE_TABS = [
  { hash: "blocklist", label: "Blocklist" },
  { hash: "limits", label: "Limits" },
] as const;
const PLAYER_LINK_TABS = [
  { platform: "steam", label: "Steam Link" },
  { platform: "xbox", label: "Xbox Link" },
  { platform: "playstation", label: "PlayStation Link" },
] as const;
export { ADMIN_NAV_SECTION_STORAGE_KEY };
function dashboardRoute(path: AdminDashboardPath) {
  return ADMIN_DASHBOARD_ROUTES.find((route) => route.path === path)!;
}
const CUSTOMER_NAV_GROUPS = [
  {
    label: "Overview",
    items: [{ path: "/admin", label: "Overview" }],
  },
  {
    label: "Moderation",
    items: [
      "Reaction Rules",
      dashboardRoute("/admin/chat-moderation"),
      { path: "/admin/evidence-vault", label: "Evidence Vault" },
      { path: "/admin/ban-cases", label: "Ban Cases" },
      { path: "/admin/image-rules", label: "Image Rules" },
      { path: "/admin/bot-defense", label: "Bot Defense" },
      { path: "/admin/mention-protection", label: "Mention Protection" },
    ],
  },
  {
    label: "Community Management",
    items: [
      { path: "/admin/lfg", label: "LFG" },
      { path: "/admin/clans", label: "Clan Management" },
      { path: "/admin/suggestions", label: "Suggestions" },
      { path: "/admin/events", label: "Events" },
      { path: "/admin/commerce", label: "Commerce" },
      { path: "/admin/marketplace", label: "Marketplace" },
      { path: "/admin/tickets", label: "Tickets" },
      { path: "/admin/managed-messages", label: "Managed Messages" },
      dashboardRoute("/admin/automation"),
      dashboardRoute("/admin/reputation"),
    ],
  },
  {
    label: "Access Control",
    items: [
      { path: "/admin/reaction-roles", label: "Reaction Roles" },
      { path: "/admin/timed-roles", label: "Timed Roles" },
      { path: "/admin/member-verification", label: "Member Verification" },
    ],
  },
  {
    label: "Integrations",
    items: [
      dashboardRoute("/admin/content-feeds"),
      "Player Link",
      { path: "/admin/webhooks", label: "Webhooks" },
      { path: "/admin/playercount", label: "Player Count" },
      dashboardRoute("/admin/wardogs-community"),
      { path: "/admin/wardogs", label: "WARDOGS targets" },
    ],
  },
  {
    label: "Configuration",
    items: [
      { path: "/admin/guild-settings", label: "Guild Settings" },
      { path: "/admin/channel-permissions", label: "Channel Permissions" },
      "Configuration History",
      { path: "/admin/audit-log", label: "Guild Audit Log" },
      ...SETTINGS_ROUTES,
    ],
  },
] as const;

export function AdminShellNav(props: ComponentProps<typeof AdminShellNavigation>) {
  return (
    <AdminSessionProvider>
      <AdminShellNavigation {...props} />
    </AdminSessionProvider>
  );
}

function AdminShellNavigation({
  currentPath,
  currentSearch,
  selectedGuildId,
  selectedGuildTier,
  playstationLinkEnabled = true,
  collapsed,
  buildNavigationHref,
  onNavigate,
}: {
  currentPath: AdminDashboardPath;
  currentSearch: string;
  selectedGuildId: string;
  selectedGuildTier?: GuildEntitlementTier | null;
  playstationLinkEnabled?: boolean;
  collapsed: boolean;
  buildNavigationHref: (path: AdminDashboardPath) => string;
  onNavigate: () => void;
}) {
  const [reactionRulesExpanded, setReactionRulesExpanded] = useState(false);
  const [playerLinkExpanded, setPlayerLinkExpanded] = useState(false);
  const session = useAdminSession();
  const savedSections = useAdminSessionState((state) => state.navSectionPreferences);
  const sectionPreferences = savedSections ?? DEFAULT_ADMIN_NAV_SECTION_PREFERENCES;
  const reactionRulesActive = isRouteActive(currentPath, "/admin/blocklist", selectedGuildId);
  const activeReactionRulesTab = getReactionRulesTabFromSearch(currentSearch);
  const playerLinkActive = isRouteActive(currentPath, "/admin/player-link", selectedGuildId);
  const activePlayerLinkPlatform = getPlayerLinkPlatformFromSearch(currentSearch);
  const ticketsActive = isRouteActive(currentPath, "/admin/tickets", selectedGuildId);
  const configurationHistoryActive =
    ticketsActive && getTicketsTabFromSearch(currentSearch) === "history";
  const playerLinkTabs = playstationLinkEnabled
    ? PLAYER_LINK_TABS
    : PLAYER_LINK_TABS.filter((tab) => tab.platform !== "playstation");
  const reactionRulesOpen = reactionRulesExpanded || reactionRulesActive;
  const playerLinkOpen = playerLinkExpanded || playerLinkActive;
  const activeSection = getActiveNavSection(currentPath, currentSearch, selectedGuildId);

  return (
    <nav
      className="admin-shell-nav mt-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2.5 pb-3"
      aria-label="Admin"
    >
      <>
        {CUSTOMER_NAV_GROUPS.map((group) => {
          const active = activeSection === group.label;
          const open = collapsed || active || sectionPreferences[group.label];
          return (
            <NavSection
              key={group.label}
              label={group.label}
              count={group.items.length}
              collapsed={collapsed}
              open={open}
              active={active}
              disclosureDisabled={collapsed || active}
              onToggle={() => {
                const previous =
                  session.store.state.navSectionPreferences ??
                  DEFAULT_ADMIN_NAV_SECTION_PREFERENCES;
                const next = { ...previous, [group.label]: !previous[group.label] };
                session.update({ navSectionPreferences: next });
                writeAdminNavSectionPreferences(next);
              }}
            >
              {open
                ? group.items.map((item) => {
                    if (item === "Configuration History") {
                      return (
                        <SidebarSubLink
                          key={item}
                          href={buildTicketsTabHref(
                            buildNavigationHref("/admin/tickets"),
                            "history",
                          )}
                          active={configurationHistoryActive}
                          label={item}
                          onNavigate={onNavigate}
                          collapsed={collapsed}
                        />
                      );
                    }

                    if (item === "Player Link") {
                      return (
                        <SidebarGroup
                          key={item}
                          label="Player Link"
                          icon={<RadioIcon className="h-4 w-4 shrink-0" />}
                          open={collapsed || playerLinkOpen}
                          active={playerLinkActive}
                          collapsed={collapsed}
                          onToggle={() => setPlayerLinkExpanded((open) => !open)}
                        >
                          {playerLinkTabs.map((tab) => {
                            const active =
                              playerLinkActive && activePlayerLinkPlatform === tab.platform;
                            return (
                              <SidebarSubLink
                                key={tab.platform}
                                href={buildPlayerLinkPlatformHref(
                                  buildNavigationHref("/admin/player-link"),
                                  tab.platform,
                                )}
                                active={active}
                                label={tab.label}
                                onNavigate={onNavigate}
                                collapsed={collapsed}
                              />
                            );
                          })}
                        </SidebarGroup>
                      );
                    }

                    if (item === "Reaction Rules") {
                      return (
                        <SidebarGroup
                          key={item}
                          label="Reaction Rules"
                          icon={<BanIcon className="h-4 w-4 shrink-0" />}
                          open={collapsed || reactionRulesOpen}
                          active={reactionRulesActive}
                          collapsed={collapsed}
                          onToggle={() => setReactionRulesExpanded((open) => !open)}
                        >
                          {REACTION_RULE_TABS.map((tab) => {
                            const active =
                              reactionRulesActive && activeReactionRulesTab === tab.hash;
                            return (
                              <SidebarSubLink
                                key={tab.hash}
                                href={buildReactionRulesTabHref(
                                  buildNavigationHref("/admin/blocklist"),
                                  tab.hash,
                                )}
                                active={active}
                                label={tab.label}
                                onNavigate={onNavigate}
                                collapsed={collapsed}
                              />
                            );
                          })}
                        </SidebarGroup>
                      );
                    }

                    const route = item;
                    return (
                      <SidebarRouteLink
                        key={route.path}
                        route={route}
                        href={buildNavigationHref(route.path)}
                        active={
                          isRouteActive(currentPath, route.path, selectedGuildId) &&
                          !(route.path === "/admin/tickets" && configurationHistoryActive)
                        }
                        locked={isRouteLocked(route.path, selectedGuildTier)}
                        collapsed={collapsed}
                        onNavigate={onNavigate}
                      />
                    );
                  })
                : group.items.map((item) => (
                    <span
                      key={typeof item === "string" ? item : item.path}
                      aria-hidden="true"
                      className="sr-only"
                    >
                      {typeof item === "string" ? item : item.label}
                    </span>
                  ))}
            </NavSection>
          );
        })}
      </>
    </nav>
  );
}

function NavSection({
  label,
  count,
  collapsed,
  open,
  active,
  disclosureDisabled,
  children,
  onToggle,
}: {
  label: AdminNavSectionLabel;
  count: number;
  collapsed: boolean;
  open: boolean;
  active: boolean;
  disclosureDisabled: boolean;
  children: ReactNode;
  onToggle: () => void;
}) {
  const contentId = "admin-nav-section-" + slugifyNavSectionLabel(label);
  return (
    <section className="space-y-1" data-nav-section={label}>
      <button
        type="button"
        className={cn(
          "admin-nav-group-label min-h-7 rounded-md transition-colors",
          collapsed && "lg:justify-center",
          active && "text-foreground",
        )}
        disabled={disclosureDisabled}
        aria-expanded={open}
        aria-controls={contentId}
        aria-current={active ? "page" : undefined}
        title={collapsed ? label : undefined}
        onClick={onToggle}
      >
        <span className={cn("whitespace-nowrap", collapsed && "lg:hidden")}>{label}</span>
        <span className={cn("ml-auto flex items-center gap-1.5", collapsed && "lg:hidden")}>
          {!open && !collapsed ? <span className="admin-nav-count">{count}</span> : null}
          <ChevronDownIcon
            className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
          />
        </span>
      </button>
      <div id={contentId}>{children}</div>
    </section>
  );
}

function slugifyNavSectionLabel(label: AdminNavSectionLabel) {
  return label
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replace(/^-|[-]$/g, "");
}

/** Sidebar section that owns the current route, or null for routes outside the sidebar. */
export function getActiveNavSection(
  currentPath: string,
  currentSearch: string,
  selectedGuildId: string,
): AdminNavSectionLabel | null {
  const ticketsActive = isRouteActive(currentPath, "/admin/tickets", selectedGuildId);
  const configurationHistoryActive =
    ticketsActive && getTicketsTabFromSearch(currentSearch) === "history";
  for (const group of CUSTOMER_NAV_GROUPS) {
    for (const item of group.items) {
      if (item === "Configuration History") {
        if (configurationHistoryActive) return group.label;
      } else if (item === "Reaction Rules") {
        if (isRouteActive(currentPath, "/admin/blocklist", selectedGuildId)) return group.label;
      } else if (item === "Player Link") {
        if (isRouteActive(currentPath, "/admin/player-link", selectedGuildId)) return group.label;
      } else if (
        isRouteActive(currentPath, item.path, selectedGuildId) &&
        !(item.path === "/admin/tickets" && configurationHistoryActive)
      ) {
        return group.label;
      }
    }
  }
  return null;
}

export function getCurrentPageLabel(currentPath: AdminDashboardPath, selectedGuildId: string) {
  const directRoute = ADMIN_DASHBOARD_ROUTES.find((route) => route.path === currentPath);
  if (directRoute) return directRoute.label;

  const normalizedGuildId = selectedGuildId.trim();
  const scopedRoute = ADMIN_DASHBOARD_ROUTES.find((route) => {
    return normalizedGuildId && buildGuildScopedPath(route.path, normalizedGuildId) === currentPath;
  });

  return scopedRoute?.label ?? "Overview";
}

function SidebarRouteLink({
  route,
  href,
  active,
  locked,
  collapsed,
  onNavigate,
}: {
  route: { path: AdminDashboardPath; label: string };
  href: string;
  active: boolean;
  locked: boolean;
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const Icon = ADMIN_FEATURE_ICONS[route.path] ?? CircleIcon;

  return (
    <NavigationLink
      href={href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? route.label : undefined}
      className={cn("admin-nav-item group", collapsed && "lg:justify-center")}
      onNavigate={onNavigate}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className={cn("min-w-0 leading-snug", collapsed && "lg:hidden")}>{route.label}</span>
      {locked && !collapsed ? (
        <span className="ml-auto" aria-label="Premium-only feature" title="Premium-only feature">
          <LockIcon className="h-3.5 w-3.5 text-muted-foreground" />
        </span>
      ) : null}
    </NavigationLink>
  );
}

function SidebarGroup({
  label,
  icon,
  open,
  active = false,
  collapsed,
  className,
  children,
  onToggle,
}: {
  label: string;
  icon: ReactNode;
  open: boolean;
  active?: boolean;
  collapsed: boolean;
  className?: string;
  children: ReactNode;
  onToggle: () => void;
}) {
  return (
    <div className={className}>
      <button
        type="button"
        className={cn("admin-nav-item w-full", active && "text-foreground")}
        aria-expanded={open}
        aria-current={active ? "page" : undefined}
        onClick={onToggle}
      >
        {icon}
        <span className={cn("flex-1 text-left", collapsed && "lg:hidden")}>{label}</span>
        <ChevronDownIcon
          className={cn(
            "h-3.5 w-3.5 text-muted-foreground transition-transform",
            open && "rotate-180",
            collapsed && "lg:hidden",
          )}
        />
      </button>
      {open ? <div className="mt-1 space-y-1">{children}</div> : null}
    </div>
  );
}

function SidebarSubLink({
  href,
  active,
  label,
  collapsed = false,
  onNavigate,
}: {
  href: string;
  active: boolean;
  label: string;
  collapsed?: boolean;
  onNavigate: () => void;
}) {
  return (
    <NavigationLink
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn("admin-nav-subitem group", collapsed && "lg:justify-center")}
      onNavigate={onNavigate}
    >
      <CircleIcon
        className={cn(
          "h-2 w-2 shrink-0",
          active ? "fill-current text-accent" : "text-muted-foreground",
        )}
      />
      <span className={cn("whitespace-nowrap", collapsed && "lg:hidden")}>{label}</span>
    </NavigationLink>
  );
}

function NavigationLink({
  href,
  disabled = false,
  children,
  onNavigate,
  onClick,
  ...props
}: {
  href: string;
  disabled?: boolean;
  children: ReactNode;
  onNavigate: () => void;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
} & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "children" | "onClick">) {
  const navigate = useNavigate();

  if (disabled) {
    return (
      <a {...props} href="#" onClick={(event) => event.preventDefault()}>
        {children}
      </a>
    );
  }

  return (
    <a
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }

        onNavigate();
        event.preventDefault();
        void navigate({ href });
      }}
      {...props}
    >
      {children}
    </a>
  );
}

function isRouteLocked(path: AdminDashboardPath, selectedGuildTier?: GuildEntitlementTier | null) {
  return getPaidAdminFeature(path) !== null && selectedGuildTier === "free";
}

function isRouteActive(
  currentPath: string,
  routePath: AdminDashboardPath,
  selectedGuildId: string,
) {
  if (routePath === currentPath) return true;
  const normalizedGuildId = selectedGuildId.trim();
  if (!normalizedGuildId) return false;
  return buildGuildScopedPath(routePath, normalizedGuildId) === currentPath;
}

function buildGuildScopedPath(path: string, guildId: string) {
  if (path === "/admin") return `/admin/${encodeURIComponent(guildId)}`;
  if (!path.startsWith("/admin/")) return path;
  if (path === "/admin/billing") {
    return path;
  }

  return `/admin/${encodeURIComponent(guildId)}${path.slice("/admin".length)}`;
}
