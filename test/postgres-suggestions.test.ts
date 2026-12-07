import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresSuggestionStore } from "../src/runtime/postgres/postgres-suggestion-store";
import type { ConsideredReply, Suggestion, SuggestionsConfig } from "../src/suggestions";
import type { SuggestionStatusEvent } from "../src/suggestions";
import { withFreshPostgres } from "./support/postgres";

const postgresOnly = {
  skip: process.env.TEST_POSTGRES_URL ? false : "TEST_POSTGRES_URL is not configured",
};

const GUILD = "guild-suggestions";

function matchesError(pattern: RegExp) {
  return (error: unknown) => {
    const messages: string[] = [];
    let current: unknown = error;
    for (let depth = 0; depth < 5 && current; depth += 1) {
      if (current instanceof Error) {
        messages.push(current.message);
        current = current.cause;
      } else {
        messages.push(String(current));
        break;
      }
    }
    return pattern.test(messages.join(" "));
  };
}

function config(overrides: Partial<SuggestionsConfig> = {}): SuggestionsConfig {
  return {
    guildId: GUILD,
    enabled: true,
    forumChannelId: "forum-channel",
    panelChannelId: "panel-channel",
    panelMessageId: "panel-message",
    panelTitle: "Suggestions",
    panelBody: "Share an idea",
    panelButtonText: "Suggest",
    prompts: [{ id: "idea", label: "Your idea", required: true }],
    categories: ["QoL", "Content"],
    statusTagIds: { gathering_feedback: "tag-gathering", planned: "tag-planned" },
    categoryTagIds: { QoL: "tag-qol" },
    replyWebhookId: "reply-webhook",
    replyWebhookCredentialId: "reply-credential",
    modRoleIds: ["mod-role"],
    modQueueChannelId: "mod-queue",
    voterRoleId: "voter-role",
    minimumTenureDays: 7,
    collapseThreshold: 3,
    submissionCooldownSeconds: 300,
    activeSuggestionLimit: 5,
    digestEnabled: true,
    digestChannelId: "digest-channel",
    digestCadenceDays: 7,
    updatedAtMs: 100,
    ...overrides,
  };
}

function suggestion(id: string, overrides: Partial<Suggestion> = {}): Suggestion {
  return {
    id,
    guildId: GUILD,
    authorId: "author-1",
    title: `Suggestion ${id}`,
    normalizedSearchText: `suggestion ${id}`,
    answers: [{ promptId: "idea", promptLabel: "Your idea", answer: `Idea ${id}` }],
    category: "QoL",
    status: "gathering_feedback",
    revision: 1,
    threadId: `thread-${id}`,
    starterMessageId: `message-${id}`,
    projectionError: null,
    supportCount: 0,
    opposeCount: 0,
    outcome: null,
    createdAtMs: 100,
    editedAtMs: null,
    updatedAtMs: 100,
    ...overrides,
  };
}

function reply(overrides: Partial<ConsideredReply> = {}): ConsideredReply {
  return {
    id: "reply-1",
    suggestionId: "suggestion-1",
    threadId: "thread-suggestion-1",
    guildId: GUILD,
    authorId: "reply-author",
    perspective: "support",
    reasoning: "Useful",
    improvement: null,
    state: "visible",
    flagCount: 0,
    webhookMessageId: "webhook-message-1",
    queueMessageId: null,
    collapsedAtMs: null,
    resolvedAtMs: null,
    resolvedByUserId: null,
    resolutionReason: null,
    createdAtMs: 100,
    updatedAtMs: 100,
    ...overrides,
  };
}

test(
  "native suggestions persist configuration, revision fencing, status history, and author limits",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresSuggestionStore(database);
      assert.equal(await store.readConfig(GUILD), null);
      assert.deepEqual(await store.listDigestConfigs(), []);

      const ideas = config();
      await store.upsertConfig(ideas);
      assert.deepEqual(await store.readConfig(GUILD), ideas);
      await store.upsertConfig(config({ guildId: "guild-no-digest", digestEnabled: false }));
      assert.deepEqual(
        (await store.listDigestConfigs()).map((entry) => entry.guildId),
        [GUILD],
      );
      const updatedConfig = config({
        enabled: false,
        panelTitle: "Ideas",
        categories: ["Content"],
        digestEnabled: false,
        updatedAtMs: 200,
      });
      await store.upsertConfig(updatedConfig);
      assert.deepEqual(await store.readConfig(GUILD), updatedConfig);

      await store.createSuggestion(suggestion("suggestion-1"));
      await store.createSuggestion(
        suggestion("suggestion-2", {
          status: "under_review",
          threadId: "thread-two",
          createdAtMs: 200,
          updatedAtMs: 300,
        }),
      );
      await store.createSuggestion(
        suggestion("suggestion-3", {
          status: "rejected",
          threadId: null,
          createdAtMs: 300,
          updatedAtMs: 200,
          outcome: {
            summary: "Not planned",
            nextStepOrLink: null,
            recordedByUserId: "moderator",
            recordedAtMs: 200,
          },
        }),
      );
      await store.createSuggestion(
        suggestion("suggestion-other", { guildId: "guild-other", threadId: "thread-other" }),
      );
      assert.deepEqual(
        await store.readSuggestion(GUILD, "suggestion-1"),
        suggestion("suggestion-1"),
      );
      assert.deepEqual(
        await store.readSuggestionByThread(GUILD, "thread-two"),
        suggestion("suggestion-2", {
          status: "under_review",
          threadId: "thread-two",
          createdAtMs: 200,
          updatedAtMs: 300,
        }),
      );
      assert.equal(await store.readSuggestionByThread(GUILD, "thread-other"), null);
      assert.deepEqual(
        (await store.listActiveSuggestions(GUILD)).map((entry) => entry.id),
        ["suggestion-2", "suggestion-1"],
      );
      assert.deepEqual(
        (await store.listSuggestions(GUILD)).map((entry) => entry.id),
        ["suggestion-2", "suggestion-3", "suggestion-1"],
      );
      assert.equal(await store.countActiveSuggestionsByAuthor(GUILD, "author-1"), 2);
      assert.equal(await store.countActiveSuggestionsByAuthor(GUILD, "author-2"), 0);
      assert.equal(
        (await store.readLatestSuggestionByAuthor(GUILD, "author-1"))?.id,
        "suggestion-3",
      );

      await assert.rejects(
        store.createSuggestion(
          suggestion("duplicate-thread", { threadId: "thread-two", createdAtMs: 400 }),
        ),
        matchesError(/suggestions_thread_unique|duplicate key/i),
      );

      const edits = await Promise.all([
        store.updateSuggestion(
          suggestion("suggestion-1", { title: "Edit A", revision: 2, updatedAtMs: 400 }),
          1,
        ),
        store.updateSuggestion(
          suggestion("suggestion-1", { title: "Edit B", revision: 2, updatedAtMs: 400 }),
          1,
        ),
      ]);
      assert.equal(edits.filter(Boolean).length, 1);
      const saved = await store.readSuggestion(GUILD, "suggestion-1");
      assert.equal(saved?.revision, 2);
      assert.ok(["Edit A", "Edit B"].includes(saved?.title ?? ""));
      assert.equal(
        await store.updateSuggestion(
          suggestion("suggestion-1", { title: "Stale", revision: 3, updatedAtMs: 500 }),
          1,
        ),
        false,
      );

      await store.createRevision({
        id: "revision-1",
        suggestionId: "suggestion-1",
        guildId: GUILD,
        revision: 1,
        title: "Suggestion suggestion-1",
        answers: [{ promptId: "idea", promptLabel: "Your idea", answer: "Idea suggestion-1" }],
        category: "QoL",
        editedByUserId: "author-1",
        createdAtMs: 100,
      });
      assert.deepEqual(await store.listRevisions(GUILD, "suggestion-1"), [
        {
          id: "revision-1",
          suggestionId: "suggestion-1",
          guildId: GUILD,
          revision: 1,
          title: "Suggestion suggestion-1",
          answers: [{ promptId: "idea", promptLabel: "Your idea", answer: "Idea suggestion-1" }],
          category: "QoL",
          editedByUserId: "author-1",
          createdAtMs: 100,
        },
      ]);
      await assert.rejects(
        store.createRevision({
          id: "revision-duplicate",
          suggestionId: "suggestion-1",
          guildId: GUILD,
          revision: 1,
          title: "Duplicate",
          answers: [],
          category: null,
          editedByUserId: "author-1",
          createdAtMs: 200,
        }),
        matchesError(/suggestion_revisions_unique|duplicate key/i),
      );

      const statusEvent = (
        id: string,
        createdAtMs: number,
        outcome: SuggestionStatusEvent["outcome"],
      ): SuggestionStatusEvent => ({
        id,
        suggestionId: "suggestion-1",
        guildId: GUILD,
        fromStatus: "gathering_feedback",
        toStatus: "planned",
        actorUserId: "moderator",
        reason: "Approved",
        outcome,
        createdAtMs,
      });
      await store.appendStatusEvent(
        statusEvent("event-1", 100, {
          summary: "Planned",
          nextStepOrLink: "https://example.test/roadmap",
          recordedByUserId: "moderator",
          recordedAtMs: 100,
        }),
      );
      await store.appendStatusEvent(statusEvent("event-2", 200, null));
      assert.deepEqual(
        (await store.listStatusEvents(GUILD, "suggestion-1")).map((event) => event.id),
        ["event-2", "event-1"],
      );
      assert.deepEqual((await store.listStatusEvents(GUILD, "suggestion-1"))[1]?.outcome, {
        summary: "Planned",
        nextStepOrLink: "https://example.test/roadmap",
        recordedByUserId: "moderator",
        recordedAtMs: 100,
      });
      await assert.rejects(
        store.appendStatusEvent(statusEvent("event-1", 300, null)),
        matchesError(/suggestion_status_events_pkey|duplicate key/i),
      );
    });
  },
);

test(
  "native suggestion votes, reply flags, digest reservations, and action rate limits persist atomically",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresSuggestionStore(database);
      await store.createSuggestion(suggestion("suggestion-1", { threadId: "thread-1" }));

      const firstVotes = await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          store.upsertVote(GUILD, "suggestion-1", `member-${index}`, "support", 1),
        ),
      );
      assert.equal(firstVotes.filter(Boolean).length, 8);
      assert.deepEqual(await store.recountVotes(GUILD, "suggestion-1"), {
        support: 8,
        oppose: 0,
      });
      await store.upsertVote(GUILD, "suggestion-1", "member-0", "oppose", 2);
      assert.deepEqual(await store.recountVotes(GUILD, "suggestion-1"), {
        support: 7,
        oppose: 1,
      });
      await store.upsertVote(GUILD, "suggestion-1", "member-0", null, 3);
      assert.deepEqual(await store.recountVotes(GUILD, "suggestion-1"), {
        support: 7,
        oppose: 0,
      });
      assert.equal(await store.deactivateVotesForMember(GUILD, "member-1", 4), 1);
      assert.equal(await store.deactivateVotesForMember(GUILD, "member-1", 5), 0);
      assert.deepEqual(await store.recountVotes(GUILD, "suggestion-1"), {
        support: 6,
        oppose: 0,
      });
      await Promise.all([
        store.upsertVote(GUILD, "suggestion-1", "member-2", "support", 6),
        store.upsertVote(GUILD, "suggestion-1", "member-2", "oppose", 6),
      ]);
      const memberTwoVotes = (await store.listVotes(GUILD, "suggestion-1")).filter(
        (vote) => vote.memberId === "member-2",
      );
      assert.equal(memberTwoVotes.length, 1);
      assert.equal(memberTwoVotes[0]?.active, true);
      const racedCounts = await store.recountVotes(GUILD, "suggestion-1");
      assert.equal(racedCounts.support + racedCounts.oppose, 6);
      assert.ok(["support", "oppose"].includes(memberTwoVotes[0]?.value ?? ""));

      const response = reply();
      await store.createConsideredReply(response);
      assert.deepEqual(await store.readConsideredReplyById(response.id), response);
      assert.deepEqual(await store.readConsideredReply(GUILD, response.id), response);
      assert.deepEqual(
        await store.readConsideredReplyByMessage(GUILD, "webhook-message-1"),
        response,
      );
      await assert.rejects(
        store.createConsideredReply(
          reply({ id: "reply-2", webhookMessageId: "webhook-message-1" }),
        ),
        matchesError(/considered_replies_webhook_message_unique|duplicate key/i),
      );

      await Promise.all(
        ["flag-member-1", "flag-member-2", "flag-member-3"].map((memberId) =>
          store.setReplyFlag(GUILD, response.id, memberId, true, 100),
        ),
      );
      assert.equal(await store.countReplyFlags(GUILD, response.id), 3);
      assert.deepEqual((await store.listReplyFlagMemberIds(GUILD, response.id)).sort(), [
        "flag-member-1",
        "flag-member-2",
        "flag-member-3",
      ]);
      await store.setReplyFlag(GUILD, response.id, "flag-member-1", false, 200);
      assert.equal(await store.countReplyFlags(GUILD, response.id), 2);
      await store.setReplyFlag(GUILD, response.id, "flag-member-1", true, 300);
      assert.equal(await store.countReplyFlags(GUILD, response.id), 3);

      const stateEdits = await Promise.all([
        store.updateConsideredReply(
          { ...response, state: "collapsed", collapsedAtMs: 400, updatedAtMs: 400 },
          "visible",
        ),
        store.updateConsideredReply(
          { ...response, state: "kept_collapsed", updatedAtMs: 400 },
          "visible",
        ),
      ]);
      assert.equal(stateEdits.filter(Boolean).length, 1);
      const savedReply = await store.readConsideredReply(GUILD, response.id);
      assert.ok(["collapsed", "kept_collapsed"].includes(savedReply?.state ?? ""));
      assert.equal(
        await store.updateConsideredReply(
          { ...response, state: "deleted", updatedAtMs: 500 },
          "visible",
        ),
        false,
      );

      const pending = {
        id: "pending-1",
        guildId: GUILD,
        authorId: "author-1",
        title: "Draft idea",
        answers: [{ promptId: "idea", promptLabel: "Your idea", answer: "Draft" }],
        category: "QoL",
        likelyDuplicateIds: ["suggestion-1"],
        expiresAtMs: 1_000,
      };
      await store.savePendingSubmission(pending);
      assert.deepEqual(await store.readPendingSubmission(pending.id), pending);
      await store.savePendingSubmission({ ...pending, title: "Updated draft", expiresAtMs: 2_000 });
      assert.deepEqual(await store.readPendingSubmission(pending.id), {
        ...pending,
        title: "Updated draft",
        expiresAtMs: 2_000,
      });
      await store.deletePendingSubmission(pending.id);
      assert.equal(await store.readPendingSubmission(pending.id), null);

      assert.equal(await store.reserveDigestRun(GUILD, "2030-01", 1_000), true);
      assert.equal(await store.reserveDigestRun(GUILD, "2030-01", 1_100), true);
      await store.completeDigestRun(GUILD, "2030-01", "digest-message", 2_000);
      assert.equal(await store.reserveDigestRun(GUILD, "2030-01", 3_000), false);
      assert.equal(await store.reserveDigestRun(GUILD, "2030-02", 3_000), true);

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        assert.equal(
          await store.consumeActionRateLimit(GUILD, "actor-1", "vote", 1_000, 3, 1_000 + attempt),
          true,
        );
      }
      assert.equal(
        await store.consumeActionRateLimit(GUILD, "actor-1", "vote", 1_000, 3, 1_004),
        false,
      );
      assert.equal(
        await store.consumeActionRateLimit(GUILD, "actor-1", "vote", 2_000, 3, 2_000),
        true,
      );
      const concurrentLimits = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          store.consumeActionRateLimit(GUILD, "actor-2", "vote", 3_000, 3, 3_000 + index),
        ),
      );
      assert.ok(concurrentLimits.filter(Boolean).length <= 3);
      assert.equal(
        (
          await database.query<{ count: number }>(
            "SELECT count FROM suggestion_action_rate_limits WHERE guild_id = $1 AND actor_user_id = $2 AND action = 'vote' AND window_start_ms = 3000",
            [GUILD, "actor-2"],
          )
        )[0]?.count,
        10,
      );
    });
  },
);
