/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Runtime tests compile under tsconfig.tests.json.
import test from "node:test";

import { buildLfgRenewalReminderMessage, parseLfgCustomId } from "../src/lfg";
import { parseLfgPost } from "../src/runtime/lfg-request-parsers";

test("parseLfgPost accepts blank extra info for optional modal submissions", () => {
  const post = parseLfgPost({
    guildId: "guild-1",
    id: "post-1",
    ownerId: "owner-1",
    ownerDisplayName: "Owner",
    serverId: "namalsk",
    serverLabel: "Namalsk",
    whenPlay: "Evenings",
    lookingFor: "Duo",
    extraInfo: "",
    channelId: "channel-1",
    messageId: null,
    active: true,
    createdAtMs: 1,
    expiresAtMs: 2,
    reminderSentAtMs: null,
    renewedAtMs: null,
    renewalsCount: 0,
    closedAtMs: null,
    closedByUserId: null,
  });

  assert.equal(post.extraInfo, "");
});

test("LFG renewal reminder button carries guild and post ids for DM interactions", () => {
  const message = buildLfgRenewalReminderMessage({
    guildId: "guild-1",
    id: "post-1",
    ownerId: "owner-1",
    ownerDisplayName: "Owner",
    serverId: "namalsk",
    serverLabel: "Namalsk",
    whenPlay: "Evenings",
    lookingFor: "Duo",
    extraInfo: "",
    channelId: "channel-1",
    messageId: null,
    active: true,
    createdAtMs: 1,
    expiresAtMs: 2,
    reminderSentAtMs: null,
    renewedAtMs: null,
    renewalsCount: 0,
    closedAtMs: null,
    closedByUserId: null,
  });

  const customId = message.components[0]?.components[0]?.custom_id;
  assert.equal(customId, "lfg:renew:guild-1:post-1");
  assert.deepEqual(parseLfgCustomId(customId ?? ""), {
    action: "renew",
    guildId: "guild-1",
    postId: "post-1",
  });
});
