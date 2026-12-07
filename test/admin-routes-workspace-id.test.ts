/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- The worker typecheck config omits Node built-ins and full node:test types conflict with Workers globals; tsconfig.tests provides the runtime test types.
import test from "node:test";

import { createAdminApiHandler as createAdminApiHandlerRuntime } from "./helpers/admin-api";
import type { AdminAccess, AdminAccessRequirement } from "../src/runtime/admin-access";
import type { PlatformLinkConfig } from "../src/runtime/contracts/platform-link-store";
import {
  createPermissiveGuildResourceValidator,
  createStaticGuildResourceValidator,
  testChannel,
  testRole,
} from "./helpers/guild-resource-validator";

function createAdminApiHandler(options: Parameters<typeof createAdminApiHandlerRuntime>[0]) {
  return createAdminApiHandlerRuntime({
    ...options,
    guildResources: options.guildResources ?? createPermissiveGuildResourceValidator(),
  });
}

interface AdminReadRoute {
  path: string;
  query?: Record<string, string>;
  stores?: Parameters<typeof createStores>[0];
  adminRouteServices?: ReturnType<typeof createAdminRouteServices>;
}

const ADMIN_READ_ROUTES: AdminReadRoute[] = [
  { path: "/admin/api/entitlement" },
  {
    path: "/admin/api/blocklist",
    adminRouteServices: createAdminRouteServices(),
  },
  {
    path: "/admin/api/timed-roles",
    adminRouteServices: createAdminRouteServices(),
  },
  { path: "/admin/api/tickets/panel" },
  { path: "/admin/api/reaction-limits" },
  {
    path: "/admin/api/evidence-vault",
    stores: { readEntitlement: async () => ({ tier: "premium", updatedAtMs: 0 }) },
  },
  { path: "/admin/api/guild-rbac/admin-role" },
  { path: "/admin/api/marketplace" },
  { path: "/admin/api/lfg" },
  { path: "/admin/api/webhook-proxy" },
  {
    path: "/admin/api/webhook-proxy/logs",
    query: { publicId: "abcdef0123456789abcdef0123456789" },
  },
  { path: "/admin/api/player-count" },
  { path: "/admin/api/player-link", query: { platform: "xbox" } },
  { path: "/admin/api/permissions/diagnostics" },
  { path: "/admin/api/permissions", query: { feature: "blocklist" } },
];

test("admin API reads preserve the workspace and guild scope in every access requirement", async () => {
  for (const route of ADMIN_READ_ROUTES) {
    for (const workspaceId of ["ws-1", null] as const) {
      const label = `${route.path} (${workspaceId ? "with workspace" : "without workspace"})`;
      const { capture, access } = createCapturingAccess();
      const handler = createAdminApiHandler({
        stores: createStores(route.stores),
        discordBotToken: "token",
        adminAccess: access,
        ...(route.adminRouteServices ? { adminRouteServices: route.adminRouteServices } : {}),
      });
      const url = new URL(route.path, "https://example.com");
      url.searchParams.set("guildId", "guild-1");
      if (workspaceId) url.searchParams.set("workspaceId", workspaceId);
      for (const [key, value] of Object.entries(route.query ?? {})) {
        url.searchParams.set(key, value);
      }

      const response = await handler(new Request(url), url);

      assert.equal(response?.status, 403, label);
      assert.deepEqual(
        capture.requirements,
        [
          workspaceId
            ? { mode: "read", guildId: "guild-1", workspaceId }
            : { mode: "read", guildId: "guild-1" },
        ],
        label,
      );
    }
  }
});

test("admin API reads reject a workspace that does not own the guild", async () => {
  const handler = createAdminApiHandler({
    stores: createStores(),
    discordBotToken: "token",
    adminAccess: {
      authorize() {
        return Promise.resolve({
          ok: false as const,
          error: {
            _tag: "Forbidden" as const,
            message: "Guild is not linked to this workspace.",
          },
        });
      },
    },
  });
  const url = new URL(
    "https://example.com/admin/api/permissions/diagnostics?workspaceId=ws-1&guildId=guild-1",
  );

  const response = await handler(new Request(url), url);

  assert.equal(response?.status, 403);
  assert.equal(
    ((await response?.json()) as { error: string } | undefined)?.error,
    "Guild is not linked to this workspace.",
  );
});

test("admin API writes persist scoped saves and reject foreign Guild resources", async () => {
  let savedConfig: PlatformLinkConfig | null = null;
  const stores = {
    ...(createStores() as Record<string, unknown>),
    platformLink: {
      readPlatformLinkConfig: async () => null,
      upsertPlatformLinkConfig: async (config: PlatformLinkConfig) => {
        savedConfig = config;
      },
      listPlatformLinks: async () => [],
    },
  } as never;

  const saveResponse = await createAdminApiHandler({
    stores,
    discordBotToken: "token",
    adminAccess: createAllowingAccess(),
  })(
    new Request("https://example.com/admin/api/player-link/config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workspaceId: "ws-1",
        guildId: "guild-1",
        platform: "xbox",
        linkedRoleId: "role-1",
        logChannelId: "channel-1",
        panelTitle: "Link your Xbox account",
        panelDescription: "Sign in with Xbox.",
        panelButtonLabel: "Link Xbox",
        panelButtonStyle: "Success",
        allowRelink: true,
        allowMultipleLinks: false,
        requireRelinkOnRejoin: true,
        whoisFields: ["profile"],
        customLinks: [],
      }),
    }),
    new URL("https://example.com/admin/api/player-link/config"),
  );

  assert.equal(saveResponse?.status, 200);
  const savedUpdatedAt = (savedConfig as PlatformLinkConfig | null)?.updatedAtMs;
  assert.deepEqual(savedConfig, {
    guildId: "guild-1",
    platform: "xbox",
    linkedRoleId: "role-1",
    logChannelId: "channel-1",
    gameAppIds: [],
    panelTitle: "Link your Xbox account",
    panelDescription: "Sign in with Xbox.",
    panelButtonLabel: "Link Xbox",
    panelButtonStyle: "Success",
    panelColor: 0x107c10,
    allowRelink: true,
    allowMultipleLinks: false,
    requireRelinkOnRejoin: true,
    whoisFields: ["profile"],
    customLinks: [],
    panelChannelId: null,
    panelMessageId: null,
    updatedAtMs: savedUpdatedAt,
  });

  savedConfig = null;
  const foreignConfigResponse = await createAdminApiHandler({
    stores,
    discordBotToken: "token",
    adminAccess: createAllowingAccess(),
    guildResources: createStaticGuildResourceValidator({
      guilds: {
        "guild-1": {
          channels: [testChannel("own-text", 0, "guild-1")],
          roles: [testRole("own-role")],
        },
        "guild-2": {
          channels: [testChannel("foreign-text", 0, "guild-2")],
          roles: [testRole("foreign-role")],
        },
      },
    }),
  })(
    new Request("https://example.com/admin/api/player-link/config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        guildId: "guild-1",
        platform: "xbox",
        linkedRoleId: "foreign-role",
        logChannelId: null,
        panelTitle: "Link Xbox",
        panelDescription: "Link your account.",
        panelButtonLabel: "Link",
        panelButtonStyle: "Success",
        allowRelink: true,
        allowMultipleLinks: false,
        whoisFields: [],
        customLinks: [],
      }),
    }),
    new URL("https://example.com/admin/api/player-link/config"),
  );

  assert.equal(foreignConfigResponse?.status, 400);
  const foreignConfigBody = (await foreignConfigResponse!.json()) as { error: string };
  assert.equal(foreignConfigBody.error, "Invalid Discord resource.");
  assert.equal(foreignConfigBody.error.includes("foreign-role"), false);
  assert.equal(savedConfig, null);

  let discordCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    discordCalls += 1;
    return new Response("{}", { status: 200 });
  };
  try {
    const publishResponse = await createAdminApiHandler({
      stores: {
        ...(createStores() as Record<string, unknown>),
        platformLink: {
          readPlatformLinkConfig: async () =>
            ({
              guildId: "guild-1",
              platform: "xbox",
              linkedRoleId: null,
              logChannelId: null,
              gameAppIds: [],
              panelTitle: "Link Xbox",
              panelDescription: "Link your account.",
              panelButtonLabel: "Link",
              panelButtonStyle: "Success",
              panelColor: 0x107c10,
              allowRelink: true,
              allowMultipleLinks: false,
              requireRelinkOnRejoin: false,
              whoisFields: [],
              customLinks: [],
              panelChannelId: null,
              panelMessageId: null,
              updatedAtMs: 1,
            }) satisfies PlatformLinkConfig,
          upsertPlatformLinkConfig: async (config: PlatformLinkConfig) => {
            savedConfig = config;
          },
          listPlatformLinks: async () => [],
        },
      } as never,
      discordBotToken: "token",
      adminAccess: createAllowingAccess(),
      guildResources: createStaticGuildResourceValidator({
        guilds: {
          "guild-1": { channels: [testChannel("own-text", 0, "guild-1")], roles: [] },
          "guild-2": { channels: [testChannel("foreign-text", 0, "guild-2")], roles: [] },
        },
      }),
    })(
      new Request("https://example.com/admin/api/player-link/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          guildId: "guild-1",
          platform: "xbox",
          panelChannelId: "foreign-text",
        }),
      }),
      new URL("https://example.com/admin/api/player-link/publish"),
    );

    assert.equal(publishResponse?.status, 400);
    assert.equal(discordCalls, 0);
    assert.equal(savedConfig, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function createCapturingAccess(): {
  capture: { requirements: AdminAccessRequirement[] };
  access: AdminAccess;
} {
  const requirements: AdminAccessRequirement[] = [];
  return {
    capture: { requirements },
    access: {
      authorize(_request: Request, requirement: AdminAccessRequirement) {
        requirements.push(requirement);
        return Promise.resolve({
          ok: false as const,
          error: { _tag: "Forbidden" as const, message: "test-stop" },
        });
      },
    },
  };
}

function createAllowingAccess() {
  return {
    authorize() {
      return Promise.resolve({ ok: true as const });
    },
  };
}

function createAdminRouteServices() {
  return {
    gatewayService: {} as never,
    adminOverviewService: {} as never,
    blocklistService: {} as never,
    timedRoleService: {} as never,
  };
}

function createStores(options?: {
  readEntitlement?: (guildId: string) => Promise<{ tier: "free" | "premium"; updatedAtMs: number }>;
}) {
  return {
    blocklist: {
      readConfig: async () => ({ botUserId: "bot-1", guilds: {} }),
    },
    timedRoles: {
      listTimedRolesByGuild: async () => [],
    },
    tickets: {
      readTicketPanelConfig: async () => null,
      upsertTicketPanelConfig: async () => {},
    },
    marketplace: {
      readMarketplaceConfig: async () => null,
      listMarketplacePosts: async () => [],
      listMarketplaceLogs: async () => [],
      upsertMarketplaceConfig: async () => {},
      closeMarketplacePost: async () => null,
    },
    lfg: {
      readLfgConfig: async () => null,
      listLfgPosts: async () => [],
      countActiveLfgPosts: async () => 0,
      upsertLfgConfig: async () => {},
      closeLfgPost: async () => null,
      updateLfgPost: async () => {},
      listDueLfgPostExpiries: async () => [],
      listDueLfgRenewalReminders: async () => [],
    },
    playerCount: {
      listPlayerCountServers: async () => [],
      readPlayerCountServer: async () => null,
      upsertPlayerCountServer: async () => {},
      deletePlayerCountServer: async () => false,
    },
    appConfig: {
      upsertAppConfig: async () => {},
    },
    guildRbac: {
      readGuildAdminRoleId: async () => null,
      upsertGuildAdminRoleId: async () => {},
    },
    webhookProxy: {
      listWebhookProxyConfigs: async () => [],
      readWebhookProxyConfig: async () => null,
      upsertWebhookProxyConfig: async () => {},
      deleteWebhookProxyConfig: async () => {},
      listWebhookProxyForwardLogs: async () => [],
    },
    guildEntitlements: {
      readGuildEntitlement: options?.readEntitlement
        ? async (guildId: string) => ({ guildId, ...(await options.readEntitlement!(guildId)) })
        : async (guildId: string) => ({ guildId, tier: "free" as const, updatedAtMs: 0 }),
    },
    guildR2Objects: {
      getGuildUsageBytes: async () => 0,
    },
    evidenceVault: {
      readConfig: async () => null,
      upsertConfig: async () => {},
    },
  } as never;
}
