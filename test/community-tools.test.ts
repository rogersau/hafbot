import assert from "node:assert/strict";
import test from "node:test";
import { createCommunityDiscord } from "../src/community-tools/discord";
import {
  automationConfigSchema,
  matchesReply,
  parseCommunityConfig,
  recurringOccurrence,
} from "../src/community-tools/config";

test("bot delivery respects a thread parent's channel overwrites", async (t) => {
  let deny = 1n << 10n;
  const sent: Array<BodyInit | null | undefined> = [];
  const parent = () => ({
    id: "200",
    guild_id: "100",
    type: 0,
    parent_id: null,
    permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: deny.toString() }],
  });
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(
      typeof input === "string" ? input : input instanceof URL ? input : input.url,
    ).pathname.replace("/api/v10", "");
    let value: unknown;
    if (path === "/channels/201/messages") {
      sent.push(init?.body);
      value = { id: "301", channel_id: "201" };
    } else if (path === "/channels/201")
      value = { id: "201", guild_id: "100", type: 11, parent_id: "200" };
    else if (path === "/channels/200") value = parent();
    else if (path === "/guilds/100/channels") value = [parent()];
    else if (path === "/guilds/100/roles")
      value = [
        {
          id: "100",
          position: 0,
          permissions: ((1n << 10n) | (1n << 13n) | (1n << 15n) | (1n << 38n)).toString(),
        },
      ];
    else if (path === "/guilds/100/members/101" || path === "/guilds/100/members/102")
      value = { roles: [] };
    else if (path === "/guilds/100") value = { id: "100", owner_id: "999" };
    else throw new Error(`Unexpected Discord request: ${path}`);
    return Response.json(value);
  });
  const discord = createCommunityDiscord("100", "test-token", "102");
  await assert.rejects(() => discord.validateChannel("201"), /View Channel/);
  deny = 0n;
  await discord.validateChannel("201");
  const chart = {
    filename: "wardogs-gold-price.png",
    description: "Daily cash per gold bar (UTC).",
    data: new Blob([Uint8Array.from([137, 80, 78, 71])], { type: "image/png" }),
    fallbackContent: "Daily price with history",
  };
  await discord.send("201", "Daily price", [], "price-nonce", chart);
  assert.ok(sent[0] instanceof FormData);
  const payload = JSON.parse(String(sent[0].get("payload_json")));
  assert.equal(payload.content, "Daily price");
  assert.equal(payload.attachments[0].filename, chart.filename);
  assert.equal(payload.attachments[0].description, chart.description);
  assert.equal(sent[0].get("files[0]") instanceof File, true);
  deny = 1n << 15n;
  await discord.send("201", "Daily price", [], "next-price-nonce", chart);
  assert.equal(JSON.parse(String(sent[1])).content, chart.fallbackContent);
});

test("voice price renames require a manageable Guild voice channel and skip an unchanged name", async (t) => {
  let guild = "100";
  let type = 2;
  let deny = "0";
  let name = "Gold price";
  const writes: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(
      typeof input === "string" ? input : input instanceof URL ? input : input.url,
    ).pathname.replace("/api/v10", "");
    switch (path) {
      case "/channels/200":
        if (init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          writes.push(body);
          name = body.name;
          return Response.json({ id: "200", guild_id: guild, type, name });
        }
        return Response.json({
          id: "200",
          guild_id: guild,
          type,
          name,
          permission_overwrites: [{ id: "100", type: 0, allow: "0", deny }],
        });
      case "/guilds/100/channels":
        return Response.json([{ id: "200", guild_id: guild, type, name }]);
      case "/guilds/100/roles":
        return Response.json([
          { id: "100", position: 0, permissions: ((1n << 10n) | (1n << 4n)).toString() },
        ]);
      case "/guilds/100/members/102":
        return Response.json({ roles: [] });
      case "/guilds/100":
        return Response.json({ id: "100", owner_id: "999" });
      default:
        throw new Error(`Unexpected Discord request: ${path}`);
    }
  });
  const discord = createCommunityDiscord("100", "test-token", "102");
  await discord.validateVoiceChannel("200");
  await discord.renameVoiceChannel("200", "Gold: 651,250 cash");
  await discord.renameVoiceChannel("200", "Gold: 651,250 cash");
  deny = "16";
  await assert.rejects(() => discord.renameVoiceChannel("200", "Gold: 1 cash"), /Manage Channels/);
  deny = "0";
  type = 0;
  await assert.rejects(() => discord.validateVoiceChannel("200"), /voice channel/);
  type = 2;
  guild = "101";
  await assert.rejects(() => discord.validateVoiceChannel("200"), /this server/);
  assert.deepEqual(writes, [{ name: "Gold: 651,250 cash" }]);
});

test("custom replies match normalized messages and config prevents duplicate command identities", () => {
  assert.equal(matchesReply(" ！ＣＯＮＮＥＣＴ ", "!connect", "exact"), true);
  assert.equal(matchesReply("!connect now", "!connect", "prefix"), true);
  assert.equal(matchesReply("!connecting", "!connect", "exact"), false);
  const config = automationConfigSchema.parse({
    enabled: true,
    commands: [{ id: "connect", trigger: "!connect", response: "Join our game" }],
  });
  assert.throws(
    () =>
      parseCommunityConfig("automation", {
        ...config,
        commands: [...config.commands, ...config.commands],
      }),
    /different ID/,
  );
  assert.throws(
    () =>
      parseCommunityConfig("automation", {
        ...config,
        commands: [{ ...config.commands[0], response: "x".repeat(2001) }],
      }),
    /Check the settings/,
  );
});
test("recurring schedules use UTC instants, wait for first occurrence and skip stale intervals", () => {
  const start = Date.UTC(2026, 10, 10, 8);
  assert.equal(recurringOccurrence(start - 1, start, 1440), null);
  assert.equal(recurringOccurrence(start + 60000, start, 1440), start);
  assert.equal(recurringOccurrence(start + 10 * 60000, start, 1440), null);
  assert.equal(recurringOccurrence(start + 86400000 + 1000, start, 1440), start + 86400000);
});
