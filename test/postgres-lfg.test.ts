import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresLfgStore } from "../src/runtime/postgres/postgres-lfg-store";
import { LfgActivePostError, LfgService, type LfgDiscordApi } from "../src/services/lfg-service";
import type { LfgApplication, LfgConfig, LfgPost } from "../src/types";
import { withFreshPostgres } from "./support/postgres";

const postgresOnly = {
  skip: process.env.TEST_POSTGRES_URL ? false : "TEST_POSTGRES_URL is not configured",
};

const GUILD = "guild-lfg";

function config(guildId = GUILD, overrides: Partial<LfgConfig> = {}): LfgConfig {
  return {
    guildId,
    noticeChannelId: "lfg-notice",
    noticeMessageId: null,
    notificationRoleId: "lfg-role",
    noticeColor: 0x2b2d31,
    counterVoiceChannelId: null,
    counterDisplayFormat: "LFG ({count})",
    approvalFlowEnabled: false,
    approvalAuditChannelId: null,
    approvalVoiceCategoryId: null,
    expiryAction: "close",
    expiryDurationHours: 24,
    serverOptions: [
      { id: "namalsk", label: "Namalsk", emoji: "🧊" },
      { id: "chernarus", label: "Chernarus", emoji: "🌲" },
    ],
    updatedAtMs: 100,
    ...overrides,
  };
}

function post(id: string, overrides: Partial<LfgPost> = {}): LfgPost {
  return {
    guildId: GUILD,
    id,
    ownerId: `owner-${id}`,
    ownerDisplayName: `Owner ${id}`,
    serverId: "namalsk",
    serverLabel: "Namalsk",
    whenPlay: "Tonight",
    lookingFor: "Squad",
    extraInfo: "",
    channelId: "lfg-channel",
    messageId: null,
    active: true,
    createdAtMs: 100,
    expiresAtMs: null,
    reminderSentAtMs: null,
    renewedAtMs: null,
    renewalsCount: 0,
    closedAtMs: null,
    closedByUserId: null,
    scope: "public",
    clanId: null,
    clanTag: null,
    persistentVoiceChannelId: null,
    ...overrides,
  };
}

function application(
  postId: string,
  applicantId: string,
  overrides: Partial<LfgApplication> = {},
): LfgApplication {
  return {
    guildId: GUILD,
    postId,
    applicantId,
    applicantDisplayName: `Applicant ${applicantId}`,
    message: "Count me in",
    status: "pending",
    createdAtMs: 100,
    updatedAtMs: 100,
    reviewedByUserId: null,
    reviewedAtMs: null,
    ...overrides,
  };
}

test(
  "native LFG configuration round-trips and notice refreshes are fenced by version and channel",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresLfgStore(database);
      assert.equal(await store.readLfgConfig(GUILD), null);

      const initial = config();
      await store.upsertLfgConfig(initial);
      assert.deepEqual(await store.readLfgConfig(GUILD), initial);

      const updated = config(GUILD, {
        noticeChannelId: "lfg-notice-2",
        notificationRoleId: "lfg-role-2",
        counterVoiceChannelId: "lfg-counter",
        counterDisplayFormat: "Looking for Group ({count})",
        approvalFlowEnabled: true,
        approvalAuditChannelId: "lfg-audit",
        approvalVoiceCategoryId: "lfg-category",
        expiryAction: "delete",
        expiryDurationHours: 12,
        serverOptions: [{ id: "both", label: "Both", emoji: null }],
        updatedAtMs: 200,
      });
      await store.upsertLfgConfig(updated);
      assert.deepEqual(await store.readLfgConfig(GUILD), updated);

      const disabled = config(GUILD, { enabled: false, updatedAtMs: 300 });
      await store.upsertLfgConfig(disabled);
      assert.deepEqual(await store.readLfgConfig(GUILD), disabled);
      assert.equal(
        await store.refreshLfgNotice({
          guildId: GUILD,
          channelId: "lfg-notice",
          previousMessageId: null,
          expectedUpdatedAtMs: 300,
          messageId: "notice-disabled",
          updatedAtMs: 400,
        }),
        false,
      );

      const refreshable = config(GUILD, { noticeMessageId: null, updatedAtMs: 500 });
      await store.upsertLfgConfig(refreshable);
      assert.equal(
        await store.refreshLfgNotice({
          guildId: GUILD,
          channelId: "other-channel",
          previousMessageId: null,
          expectedUpdatedAtMs: 500,
          messageId: "notice-wrong-channel",
          updatedAtMs: 600,
        }),
        false,
      );
      assert.equal(
        await store.refreshLfgNotice({
          guildId: GUILD,
          channelId: "lfg-notice",
          previousMessageId: null,
          expectedUpdatedAtMs: 500,
          messageId: "notice-1",
          updatedAtMs: 600,
        }),
        true,
      );
      assert.deepEqual(await store.readLfgConfig(GUILD), {
        ...refreshable,
        noticeMessageId: "notice-1",
        updatedAtMs: 600,
      });
      assert.equal(
        await store.refreshLfgNotice({
          guildId: GUILD,
          channelId: "lfg-notice",
          previousMessageId: null,
          expectedUpdatedAtMs: 500,
          messageId: "notice-stale",
          updatedAtMs: 700,
        }),
        false,
      );
      assert.equal(
        await store.refreshLfgNotice({
          guildId: GUILD,
          channelId: "lfg-notice",
          previousMessageId: "notice-1",
          expectedUpdatedAtMs: 600,
          messageId: "notice-2",
          updatedAtMs: 700,
        }),
        true,
      );

      const racy = config(GUILD, { noticeMessageId: null, updatedAtMs: 800 });
      await store.upsertLfgConfig(racy);
      const refreshes = await Promise.all([
        store.refreshLfgNotice({
          guildId: GUILD,
          channelId: "lfg-notice",
          previousMessageId: null,
          expectedUpdatedAtMs: 800,
          messageId: "notice-race-a",
          updatedAtMs: 900,
        }),
        store.refreshLfgNotice({
          guildId: GUILD,
          channelId: "lfg-notice",
          previousMessageId: null,
          expectedUpdatedAtMs: 800,
          messageId: "notice-race-b",
          updatedAtMs: 900,
        }),
      ]);
      assert.equal(refreshes.filter(Boolean).length, 1);
      const saved = await store.readLfgConfig(GUILD);
      assert.ok(["notice-race-a", "notice-race-b"].includes(saved?.noticeMessageId ?? ""));
      assert.equal(saved?.updatedAtMs, 900);
    });
  },
);

test(
  "native LFG posts persist lifecycle state, active-owner lookups, expiries, and renewal reminders",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresLfgStore(database);
      await store.upsertLfgConfig(config());
      await store.upsertLfgConfig(config("guild-nothing", { expiryAction: "nothing" }));
      await store.upsertLfgConfig(config("guild-reminders"));

      await store.createLfgPost(post("older", { createdAtMs: 100 }));
      await store.createLfgPost(
        post("newer", { createdAtMs: 300, ownerId: "owner-shared", messageId: "message-newer" }),
      );
      await store.createLfgPost(
        post("closed", {
          createdAtMs: 200,
          active: false,
          closedAtMs: 250,
          closedByUserId: "admin",
        }),
      );
      await store.createLfgPost(post("other-guild", { guildId: "guild-other", createdAtMs: 400 }));
      await store.createLfgPost(post("shared-older", { createdAtMs: 50, ownerId: "owner-shared" }));

      assert.deepEqual(
        (await store.listLfgPosts(GUILD)).map((entry) => entry.id),
        ["newer", "closed", "older", "shared-older"],
      );
      assert.deepEqual(
        (await store.listLfgPosts(GUILD, { activeOnly: true })).map((entry) => entry.id),
        ["newer", "older", "shared-older"],
      );
      assert.equal(await store.countActiveLfgPosts(GUILD), 3);
      assert.equal(await store.countActiveLfgPosts("guild-other"), 1);
      assert.deepEqual(
        await store.readLfgPost(GUILD, "newer"),
        post("newer", {
          createdAtMs: 300,
          ownerId: "owner-shared",
          messageId: "message-newer",
        }),
      );
      assert.equal((await store.readActiveLfgPostByOwner(GUILD, "owner-shared"))?.id, "newer");
      await store.updateLfgPostMessage({
        guildId: GUILD,
        postId: "older",
        messageId: "message-older",
      });
      const edited = {
        ...post("older", { messageId: "message-older" }),
        serverId: "chernarus",
        serverLabel: "Chernarus",
        lookingFor: "Duo",
        renewedAtMs: 400,
        renewalsCount: 1,
        expiresAtMs: 5_000,
      };
      await store.updateLfgPost(edited);
      assert.deepEqual(await store.readLfgPost(GUILD, "older"), edited);

      assert.equal(
        (
          await store.closeLfgPost({
            guildId: GUILD,
            postId: "newer",
            closedByUserId: "owner-shared",
            closedAtMs: 600,
          })
        ).active,
        false,
      );
      await assert.rejects(
        store.closeLfgPost({
          guildId: GUILD,
          postId: "newer",
          closedByUserId: "owner-shared",
          closedAtMs: 601,
        }),
        /already closed or missing/,
      );

      const now = 2_000_000;
      await store.createLfgPost(post("expired", { expiresAtMs: 1_000_000, createdAtMs: 1 }));
      await store.createLfgPost(
        post("reminder-soon", {
          expiresAtMs: now + 30 * 60 * 1_000,
          createdAtMs: 2,
        }),
      );
      await store.createLfgPost(
        post("reminder-boundary", {
          expiresAtMs: now + 60 * 60 * 1_000,
          createdAtMs: 3,
        }),
      );
      await store.createLfgPost(
        post("later", { expiresAtMs: now + 5 * 60 * 60 * 1_000, createdAtMs: 4 }),
      );
      await store.createLfgPost(post("no-expiry", { expiresAtMs: null, createdAtMs: 5 }));
      await store.createLfgPost(
        post("reminder-already-sent", {
          expiresAtMs: now + 30 * 60 * 1_000,
          reminderSentAtMs: 10,
          createdAtMs: 6,
        }),
      );
      await store.createLfgPost(
        post("inactive-expired", {
          active: false,
          expiresAtMs: now - 1,
          createdAtMs: 7,
        }),
      );
      await store.createLfgPost(
        post("nothing-expired", {
          guildId: "guild-nothing",
          expiresAtMs: 1_500_000,
          createdAtMs: 8,
        }),
      );
      await store.createLfgPost(
        post("unconfigured-expired", {
          guildId: "guild-unconfigured",
          expiresAtMs: 1_500_000,
          createdAtMs: 9,
        }),
      );

      assert.deepEqual(
        (await store.listDueLfgPostExpiries(now, 50)).map((entry) => entry.id),
        ["older", "expired", "unconfigured-expired"],
      );
      assert.deepEqual(
        (await store.listDueLfgPostExpiries(now, 50, ["guild-unconfigured"])).map(
          (entry) => entry.id,
        ),
        ["older", "expired"],
      );
      assert.deepEqual(
        (await store.listDueLfgPostExpiries(now, 1)).map((entry) => entry.id),
        ["older"],
      );
      assert.deepEqual(
        (await store.listDueLfgRenewalReminders(now, 50)).map((entry) => entry.id),
        ["reminder-soon", "reminder-boundary"],
      );
      assert.deepEqual(
        (await store.listDueLfgRenewalReminders(now, 50, [GUILD])).map((entry) => entry.id),
        [],
      );
      assert.equal((await store.listDueLfgRenewalReminders(now, 1)).length, 1);
    });
  },
);

test(
  "native LFG applications enforce unique membership and voice-channel mappings",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresLfgStore(database);
      await store.createLfgPost(post("application-post"));
      await store.createLfgApplication(application("application-post", "applicant-1"));
      await store.createLfgApplication(
        application("application-post", "applicant-2", { createdAtMs: 200 }),
      );
      assert.deepEqual(
        await store.readLfgApplication(GUILD, "application-post", "applicant-1"),
        application("application-post", "applicant-1"),
      );
      assert.deepEqual(
        (await store.listLfgApplicationsForPost(GUILD, "application-post")).map(
          (entry) => entry.applicantId,
        ),
        ["applicant-2", "applicant-1"],
      );
      assert.deepEqual(
        (await store.listLfgApplicationsForPost(GUILD, "application-post", { status: "pending" }))
          .length,
        2,
      );

      const duplicates = await Promise.allSettled([
        store.createLfgApplication(application("application-post", "racer")),
        store.createLfgApplication(application("application-post", "racer")),
      ]);
      assert.equal(duplicates.filter((result) => result.status === "fulfilled").length, 1);
      assert.equal(
        (
          await database.query<{ count: number }>(
            "SELECT COUNT(*)::int AS count FROM lfg_applications WHERE guild_id = $1 AND post_id = $2 AND applicant_id = 'racer'",
            [GUILD, "application-post"],
          )
        )[0]?.count,
        1,
      );

      const accepted = {
        ...application("application-post", "applicant-1"),
        status: "accepted" as const,
        updatedAtMs: 300,
        reviewedByUserId: "owner-application-post",
        reviewedAtMs: 300,
      };
      await store.updateLfgApplication(accepted);
      assert.deepEqual(
        await store.readLfgApplication(GUILD, "application-post", "applicant-1"),
        accepted,
      );
      assert.deepEqual(
        (
          await store.listLfgApplicationsForPost(GUILD, "application-post", {
            status: "accepted",
          })
        ).map((entry) => entry.applicantId),
        ["applicant-1"],
      );
      assert.deepEqual((await store.listLfgApplicationsForPost(GUILD, "other-post")).length, 0);

      await store.upsertLfgVoiceChannel({
        guildId: GUILD,
        postId: "application-post",
        channelId: "voice-1",
        createdAtMs: 100,
        updatedAtMs: 100,
      });
      assert.deepEqual(await store.readLfgVoiceChannel(GUILD, "application-post"), {
        guildId: GUILD,
        postId: "application-post",
        channelId: "voice-1",
        createdAtMs: 100,
        updatedAtMs: 100,
      });
      assert.deepEqual(
        await store.readLfgVoiceChannelByChannelId("voice-1"),
        await store.readLfgVoiceChannel(GUILD, "application-post"),
      );
      const raced = await Promise.allSettled([
        store.upsertLfgVoiceChannel({
          guildId: GUILD,
          postId: "application-post",
          channelId: "voice-2",
          createdAtMs: 100,
          updatedAtMs: 200,
        }),
        store.upsertLfgVoiceChannel({
          guildId: GUILD,
          postId: "application-post",
          channelId: "voice-3",
          createdAtMs: 100,
          updatedAtMs: 200,
        }),
      ]);
      assert.equal(raced.filter((result) => result.status === "fulfilled").length, 2);
      const mapping = await store.readLfgVoiceChannel(GUILD, "application-post");
      assert.ok(["voice-2", "voice-3"].includes(mapping?.channelId ?? ""));
      assert.equal(
        (
          await database.query<{ count: number }>(
            "SELECT COUNT(*)::int AS count FROM lfg_voice_channels WHERE guild_id = $1 AND post_id = $2",
            [GUILD, "application-post"],
          )
        )[0]?.count,
        1,
      );
      await store.deleteLfgVoiceChannel(GUILD, "application-post");
      assert.equal(await store.readLfgVoiceChannel(GUILD, "application-post"), null);
      assert.equal(await store.readLfgVoiceChannelByChannelId("voice-2"), null);
    });
  },
);

test(
  "native LFG post creation rolls back publication failures and blocks a second active post per owner",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresLfgStore(database);
      await store.upsertLfgConfig(config());
      let failMessage = true;
      let messageSequence = 0;
      const edited: string[] = [];
      const discord: LfgDiscordApi = {
        async createChannelMessage(channelId) {
          if (failMessage) throw new Error("Discord unavailable");
          messageSequence += 1;
          return { id: `message-${messageSequence}`, channel_id: channelId, content: "" };
        },
        async editChannelMessage(channelId, messageId) {
          edited.push(messageId);
          return { id: messageId, channel_id: channelId, content: "" };
        },
        async deleteChannelMessage() {},
        async createUserDmMessage(_userId, body) {
          return { id: "dm", channel_id: "dm", content: JSON.stringify(body) };
        },
        async addGuildMemberRole() {},
        async removeGuildMemberRole() {},
        async modifyChannel() {},
      };
      const service = new LfgService(store, discord);
      const input = {
        guildId: GUILD,
        channelId: "lfg-channel",
        ownerId: "rollback-owner",
        ownerDisplayName: "Rollback Owner",
        serverId: "namalsk",
        whenPlay: "Tonight",
        lookingFor: "Squad",
        extraInfo: "",
      };
      await assert.rejects(service.createPost(input), /Discord unavailable/);
      const rolledBack = (await store.listLfgPosts(GUILD)).find(
        (entry) => entry.ownerId === "rollback-owner",
      );
      assert.equal(rolledBack?.active, false);
      assert.equal(rolledBack?.closedByUserId, "rollback-owner");
      assert.equal(rolledBack?.messageId, null);
      assert.equal(typeof rolledBack?.closedAtMs, "number");

      failMessage = false;
      const created = await service.createPost({ ...input, ownerId: "success-owner" });
      assert.equal(created.messageId, "message-1");
      assert.deepEqual(await store.readLfgPost(GUILD, created.id), created);
      await assert.rejects(
        service.createPost({ ...input, ownerId: "success-owner" }),
        (error: unknown) => error instanceof LfgActivePostError,
      );

      const closed = await service.closePost({
        guildId: GUILD,
        postId: created.id,
        closedByUserId: "success-owner",
      });
      assert.equal(closed.active, false);
      assert.equal(closed.messageId, "message-1");
      assert.deepEqual(edited, ["message-1"]);
      assert.equal((await store.readLfgPost(GUILD, created.id))?.active, false);
      await new Promise((resolve) => setTimeout(resolve, 5));
      const reopened = await service.createPost({ ...input, ownerId: "success-owner" });
      assert.equal(reopened.active, true);
      assert.equal(reopened.messageId, "message-2");
    });
  },
);
