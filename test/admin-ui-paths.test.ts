/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- The worker typecheck config omits Node built-ins and full node:test types conflict with Workers globals; tsconfig.tests provides the runtime test types.
import test from "node:test";

import {
  buildAdminGuildDirectoryApiPath,
  buildAdminOverviewApiPath,
  buildAdminDashboardHref,
  getDiscordSignInCallbackUrl,
} from "../src/admin/lib/dashboard-urls";
import { buildGuildAdminRoleApiPath } from "../src/admin/components/guild-admin-role-card";
import {
  ADMIN_GUILD_DASHBOARD_PATHS,
  isAdminDashboardPath,
  normalizeAdminDashboardPath,
} from "../src/admin/dashboard-routes";
import {
  buildCommerceTabHref,
  getAdminRouteState,
  getCommerceTabFromSearch,
} from "../src/admin/lib/admin-route-state";

test("trailing slash on admin root is normalized to admin dashboard", () => {
  assert.equal(isAdminDashboardPath("/admin/"), true);
  assert.equal(normalizeAdminDashboardPath("/admin/"), "/admin/");
});

test("getDiscordSignInCallbackUrl keeps safe dashboard paths and rejects external redirects", () => {
  assert.equal(getDiscordSignInCallbackUrl(""), "/admin");
  assert.equal(getDiscordSignInCallbackUrl("?other=value"), "/admin");
  assert.equal(getDiscordSignInCallbackUrl("?next=%2Fadmin%2Fgateway"), "/admin");
  assert.equal(
    getDiscordSignInCallbackUrl("?next=%2Fadmin%2Fguild-1%2Ftickets"),
    "/admin/guild-1/tickets",
  );
  assert.equal(getDiscordSignInCallbackUrl("?next=https%3A%2F%2Fevil.com"), "/admin");
  assert.equal(getDiscordSignInCallbackUrl("?next=%2Fevil"), "/admin");
});

test("admin overview and guild directory refresh paths bypass cached Discord lookups", () => {
  assert.equal(buildAdminOverviewApiPath(false), "/admin/api/overview");
  assert.equal(buildAdminOverviewApiPath(true), "/admin/api/overview?refresh=1");
  assert.equal(buildAdminGuildDirectoryApiPath(false), "/admin/api/guilds");
  assert.equal(buildAdminGuildDirectoryApiPath(true), "/admin/api/guilds?refresh=1");
});

test("guild admin role path preserves the guild id", () => {
  assert.equal(
    buildGuildAdminRoleApiPath("guild 1"),
    "/admin/api/guild-rbac/admin-role?guildId=guild+1",
  );
});

test("admin guild overview and guild-scoped feature routes are dashboard routes", () => {
  assert.equal(isAdminDashboardPath("/admin/guild-1"), true);
  assert.equal(normalizeAdminDashboardPath("/admin/guild-1"), "/admin/guild-1");
  assert.equal(isAdminDashboardPath("/admin/guild-1/tickets"), true);
  assert.equal(normalizeAdminDashboardPath("/admin/guild-1/tickets"), "/admin/guild-1/tickets");
  assert.equal(isAdminDashboardPath("/admin/guild-1/player-link"), true);
  assert.equal(
    normalizeAdminDashboardPath("/admin/guild-1/player-link"),
    "/admin/guild-1/player-link",
  );
  assert.equal(isAdminDashboardPath("/admin/guild-1/troubleshooting"), true);
  assert.equal(
    normalizeAdminDashboardPath("/admin/guild-1/troubleshooting"),
    "/admin/guild-1/troubleshooting",
  );
});

test("removed Steam Link dashboard alias is not a dashboard route", () => {
  assert.equal(isAdminDashboardPath("/admin/guild-1/steam-link"), false);
  assert.equal(normalizeAdminDashboardPath("/admin/guild-1/steam-link"), "/admin");
});

test("reserved admin paths are not treated as guild dashboard routes", () => {
  assert.equal(isAdminDashboardPath("/admin/login"), false);
  assert.equal(isAdminDashboardPath("/admin/logout"), false);
  assert.equal(isAdminDashboardPath("/admin/api/tickets"), false);
  assert.equal(isAdminDashboardPath("/admin/assets/admin.js"), false);
  assert.equal(normalizeAdminDashboardPath("/admin/login"), "/admin");
});

test("admin billing route is a dashboard route", () => {
  assert.equal(isAdminDashboardPath("/admin/billing"), true);
  assert.equal(normalizeAdminDashboardPath("/admin/billing"), "/admin/billing");
});

test("dashboard href preserves the guild id", () => {
  assert.equal(buildAdminDashboardHref("/admin/blocklist", "guild-1"), "/admin/guild-1/blocklist");
  assert.equal(buildAdminDashboardHref("/admin/audit-log", "guild-1"), "/admin/guild-1/audit-log");
  assert.equal(
    buildAdminDashboardHref("/admin/image-rules", "guild-1"),
    "/admin/guild-1/image-rules",
  );
  assert.equal(
    buildAdminDashboardHref("/admin/automation", "guild-1"),
    "/admin/guild-1/automation",
  );
  assert.equal(buildAdminDashboardHref("/admin/guild-1", "guild-2"), "/admin/guild-2");
  assert.equal(buildAdminDashboardHref("/admin/tickets", ""), "/admin");
});

test("every guild-scoped dashboard route builds a guild-scoped href", () => {
  for (const path of ADMIN_GUILD_DASHBOARD_PATHS) {
    const section = path.slice("/admin/".length);
    assert.equal(buildAdminDashboardHref(path, "guild-1"), `/admin/guild-1/${section}`);
    assert.equal(isAdminDashboardPath(`/admin/guild-1/${section}`), true);
  }
});

test("admin route state selects the Player Link platform from the query string", () => {
  assert.equal(
    getAdminRouteState({
      pathname: "/admin/guild-1/player-link",
      search: "?platform=xbox",
    }).playerLinkPlatform,
    "xbox",
  );
  assert.equal(
    getAdminRouteState({
      pathname: "/admin/guild-1/player-link",
      search: "",
    }).playerLinkPlatform,
    "steam",
  );
});

test("commerce route state selects a supported tab and defaults to offerings", () => {
  assert.equal(getCommerceTabFromSearch("?tab=support"), "support");
  assert.equal(getCommerceTabFromSearch("?tab=unknown"), "offerings");
  assert.equal(
    getAdminRouteState({ pathname: "/admin/guild-1/commerce", search: "" }).commerceTab,
    "offerings",
  );
});

test("buildCommerceTabHref preserves existing route search", () => {
  assert.equal(
    buildCommerceTabHref("/admin/guild-1/commerce?guildId=guild-1#support", "support"),
    "/admin/guild-1/commerce?guildId=guild-1&tab=support",
  );
});
