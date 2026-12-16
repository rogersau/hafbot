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
  await discord.send("201", "Daily announcement", [], "price-nonce");
  const payload = JSON.parse(String(sent[0]));
  assert.equal(payload.content, "Daily announcement");
  assert.deepEqual(payload.allowed_mentions, { parse: [], roles: [] });
  assert.equal(payload.nonce, "price-nonce");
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
