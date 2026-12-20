import assert from "node:assert/strict";
import test from "node:test";
import { getSlashCommandDefinitions } from "../src/discord-commands";
import {
  handleApplicationCommand,
  type ApplicationCommandHandlerOptions,
} from "../src/runtime/application-command-handler";
import type { RuntimeAppOptions, RuntimeStores } from "../src/runtime/app-types";
import { ALL_FEATURES_ENABLED, parseFeatureFlags } from "../src/runtime/features";
import { createWardogsGoldData } from "../src/wardogs/gold-data";
import {
  DEFAULT_GOLD_VOICE_FORMAT,
  GOLD_DAY_MS,
  describeWardogsGoldChart,
  formatWardogsGoldChannelName,
  formatWardogsGoldStatus,
  isGoldVoiceFormat,
} from "../src/wardogs/gold-status";
import { applicationCommandServices } from "./support/handler-services";

const guildId = "111111111111111111";
const userId = "222222222222222222";
const priceDay = Date.parse("2026-11-21T00:00:00Z");

async function runCommand(
  subcommand: "gold" | "gold-daily",
  stores: RuntimeStores,
  wardogsGold: NonNullable<RuntimeAppOptions["wardogsGold"]>,
  subOptions: Array<{ type: number; name: string; value: string | boolean }> = [],
  settings: {
    permissions?: string;
    communityTools?: ApplicationCommandHandlerOptions["communityTools"];
  } = {},
) {
  const response = await handleApplicationCommand(
    {
      type: 2,
      guild_id: guildId,
      member: { user: { id: userId }, permissions: settings.permissions },
      data: { name: "wardogs", options: [{ type: 1, name: subcommand, options: subOptions }] },
    },
    stores,
    "bot-token",
    ALL_FEATURES_ENABLED,
    {
      wardogsGold,
      communityTools: settings.communityTools,
      services: applicationCommandServices({}),
    },
  );
  return ((await response.json()) as { data: { content: string; flags: number } }).data;
}

test("WARDOGS gold shares a keyed lookup and refreshes its cache across midnight UTC", async () => {
  let now = priceDay - 1000;
  let calls = 0;
  const wardogsGold = createWardogsGoldData({
    now: () => now,
    goldApiKey: "test-gold-key",
    fetcher: async (url, init) => {
      calls += 1;
      assert.equal(url, "https://wardogserverlist.com/api/gold-bars");
      assert.equal(new Headers(init?.headers).get("x-api-key"), "test-gold-key");
      assert.equal(init?.redirect, "error");
      return Response.json({
        latest:
          now < priceDay
            ? { ts: priceDay - GOLD_DAY_MS, price: 621_425 }
            : { ts: priceDay, price: 651_250 },
        points: [
          [priceDay - 7 * GOLD_DAY_MS, 1_100_001],
          [priceDay - GOLD_DAY_MS, 621_425],
          [priceDay, 650_000],
        ],
      });
    },
  });
  const stores = {} as RuntimeStores;
  const first = await Promise.all([
    runCommand("gold", stores, wardogsGold),
    runCommand("gold", stores, wardogsGold),
  ]);
  assert.equal(calls, 1);
  assert.equal(first[0].flags, 64);
  assert.match(first[0].content, /621,425 cash.*\nPrice for 20 Nov 2026 UTC/);
  assert.deepEqual(first[0], first[1]);
  now += 2000;
  const today = await runCommand("gold", stores, wardogsGold);
  assert.equal(calls, 2);
  assert.match(today.content, /651,250 cash.*\nPrice for 21 Nov 2026 UTC/);
  assert.match(today.content, /\+4\.8% vs\. yesterday/);
  assert.match(today.content, /20 Nov 2026 · 621,425\n21 Nov 2026 · 651,250/);
  assert.doesNotMatch(today.content, /1,100,001|650,000/);
  assert.match(today.content, /WARDOGS Server List/);
});

test("WARDOGS gold command handles unconfigured feed, feed errors, and feature flags", async () => {
  const unconfigured = await runCommand("gold", {} as RuntimeStores, createWardogsGoldData());
  assert.match(unconfigured.content, /configure the WARDOGS gold price feed/);

  const failing = createWardogsGoldData({
    goldApiKey: "test-gold-key",
    fetcher: async () => new Response(null, { status: 503 }),
  });
  const unavailable = await runCommand("gold", {} as RuntimeStores, failing);
  assert.match(unavailable.content, /temporarily unavailable/);

  assert.ok(
    getSlashCommandDefinitions(parseFeatureFlags({})).some((command) => command.name === "wardogs"),
  );
  assert.ok(
    !getSlashCommandDefinitions(parseFeatureFlags({ DISABLE_WARDOGS_GOLD: "true" })).some(
      (command) => command.name === "wardogs",
    ),
  );
  assert.ok(
    !getSlashCommandDefinitions(parseFeatureFlags({ DISABLE_WARDOGS_COMMUNITY: "true" })).some(
      (command) => command.name === "wardogs",
    ),
  );
});

test("WARDOGS daily gold settings require HAF admin access and are scoped to the invoking Guild", async () => {
  const stores = {
    guildRbac: {
      async readGuildAdminRoleId() {
        return null;
      },
      async readManageServerAdminEnabled() {
        return false;
      },
      async listGuildAdminRoleAssignments() {
        return [];
      },
      async setManageServerAdminEnabled() {},
      async upsertGuildAdminRoleId() {},
    },
  } as unknown as RuntimeStores;
  const calls: Array<{ guildId: string; channel: string | null | undefined }> = [];
  const communityTools = {
    async handleInteraction() {
      return null;
    },
    async configureWardogsGold(targetGuildId: string, channel: string | null | undefined) {
      calls.push({ guildId: targetGuildId, channel });
      return "Daily settings";
    },
  } satisfies NonNullable<ApplicationCommandHandlerOptions["communityTools"]>;
  const wardogsGold = createWardogsGoldData();
  const target = [{ type: 7, name: "channel", value: "1234" }];
  const off = [{ type: 5, name: "off", value: true }];
  const denied = await runCommand("gold-daily", stores, wardogsGold, target, { communityTools });
  assert.match(denied.content, /Administrator/);
  assert.deepEqual(calls, []);
  const admin = { communityTools, permissions: "8" };
  assert.match(
    (await runCommand("gold-daily", stores, wardogsGold, [...target, ...off], admin)).content,
    /Choose a channel or turn/,
  );
  await runCommand("gold-daily", stores, wardogsGold, target, admin);
  await runCommand("gold-daily", stores, wardogsGold, off, admin);
  assert.deepEqual(calls, [
    { guildId, channel: "1234" },
    { guildId, channel: null },
  ]);
});

test("WARDOGS gold formatters validate templates, format posts, and describe chart alt text", () => {
  const status = {
    latest: { ts: priceDay, price: 651_250 },
    history: [
      { ts: priceDay - GOLD_DAY_MS, price: 621_425 },
      { ts: priceDay, price: 651_250 },
    ],
  };
  assert.equal(isGoldVoiceFormat(DEFAULT_GOLD_VOICE_FORMAT), true);
  assert.equal(isGoldVoiceFormat("Gold {price} ({change}) {date}"), true);
  assert.equal(isGoldVoiceFormat("Gold {unknown}"), false);
  assert.equal(isGoldVoiceFormat("Line 1\nLine 2"), false);
  assert.equal(formatWardogsGoldChannelName(status), "Gold: 651,250");
  assert.equal(
    formatWardogsGoldChannelName(status, "Gold {price} ({change}) · {date}"),
    "Gold 651,250 (+4.8%) · 21 Nov 2026",
  );
  assert.match(formatWardogsGoldStatus(status, "summary"), /651,250 cash/);
  assert.doesNotMatch(formatWardogsGoldStatus(status, "summary"), /Price history/);
  assert.match(formatWardogsGoldStatus(status, "chart"), /```/);
  assert.match(formatWardogsGoldStatus(status, "image"), /^### WARDOGS Gold Exchange/);
  assert.match(describeWardogsGoldChart(status), /20 Nov 2026, 621,425\. 21 Nov 2026, 651,250\./);
});
