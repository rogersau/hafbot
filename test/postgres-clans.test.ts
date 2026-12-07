import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresClanStore } from "../src/runtime/postgres/postgres-clan-store";
import type {
  Clan,
  ClanApplication,
  ClanHistoryEvent,
  ClanInvitation,
  ClanManagementConfig,
  ClanMembership,
  ClanMembershipBlock,
  ClanOwnershipTransfer,
  ClanRequest,
} from "../src/clans";
import { withFreshPostgres } from "./support/postgres";

const postgresOnly = {
  skip: process.env.TEST_POSTGRES_URL ? false : "TEST_POSTGRES_URL is not configured",
};

const GUILD = "guild-clans";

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

function config(overrides: Partial<ClanManagementConfig> = {}): ClanManagementConfig {
  return {
    guildId: GUILD,
    enabled: true,
    reviewerRoleIds: ["reviewer-role"],
    staffAccessRoleIds: ["staff-role"],
    eligibilityAllowedRoleIds: ["member-role"],
    eligibilityRequiredRoleIds: ["verified-role"],
    minimumAccountAgeDays: 7,
    minimumGuildTenureDays: 14,
    requestCooldownDays: 7,
    invitationExpiryDays: 7,
    applicationExpiryDays: 7,
    localClansMax: 10,
    localMembersMax: 50,
    localOfficersMax: 5,
    categoryId: "category",
    requestPanelChannelId: "request-panel",
    requestPanelMessageId: "request-message",
    requestReviewCategoryId: "review-category",
    requestPanelTitle: "Create a Clan",
    requestPanelDescription: "Submit a Clan creation request for staff review.",
    requestPanelButtonLabel: "Create Clan",
    requestPanelColor: 0x5865f2,
    boardEnabled: true,
    boardChannelId: "board-channel",
    boardChannelType: "forum",
    roleNameTemplate: "[{tag}] {name}",
    textChannelNameTemplate: "{tag}-chat",
    voiceChannelNameTemplate: "{tag} Voice",
    inactivityEnabled: true,
    inactivityWarningDays: 60,
    inactivityArchiveDays: 90,
    publicLfgAttributionEnabled: true,
    updatedAtMs: 100,
    ...overrides,
  };
}

function request(id: string, overrides: Partial<ClanRequest> = {}): ClanRequest {
  return {
    id,
    guildId: GUILD,
    requesterId: "requester-1",
    name: `Clan ${id}`,
    normalizedName: `clan ${id}`,
    tag: id.toUpperCase(),
    normalizedTag: id,
    description: "Friendly PvE clan",
    focus: "PvE",
    recruitmentState: "applications-open",
    proposedOfficerIds: ["officer-1"],
    status: "pending",
    revision: 1,
    reviewerId: null,
    reviewReason: null,
    clanId: null,
    createdAtMs: 100,
    updatedAtMs: 100,
    terminalAtMs: null,
    retentionExpiresAtMs: null,
    reviewChannelId: null,
    reviewMessageId: null,
    reviewTicketState: "pending",
    reviewTicketError: null,
    ...overrides,
  };
}

function clan(id: string, overrides: Partial<Clan> = {}): Clan {
  return {
    id,
    guildId: GUILD,
    requestId: `request-${id}`,
    name: `Clan ${id}`,
    normalizedName: `clan ${id}`,
    tag: id.toUpperCase(),
    normalizedTag: id,
    description: "Friendly PvE clan",
    focus: "PvE",
    icon: null,
    recruitmentState: "applications-open",
    lifecycleState: "active",
    roleId: `role-${id}`,
    textChannelId: `text-${id}`,
    voiceChannelId: `voice-${id}`,
    boardProjectionId: `board-${id}`,
    boardProjectionChannelId: `board-channel-${id}`,
    operation: null,
    degradedReason: null,
    sensitiveManagementFrozen: false,
    clanLfgLeadershipOnly: false,
    latestActivityAtMs: null,
    latestActivityType: null,
    inactivityWarnedAtMs: null,
    deletionDueAtMs: null,
    createdAtMs: 100,
    updatedAtMs: 100,
    permanentlyDeletedAtMs: null,
    ...overrides,
  };
}

function membership(
  clanId: string,
  userId: string,
  overrides: Partial<ClanMembership> = {},
): ClanMembership {
  return {
    clanId,
    guildId: GUILD,
    userId,
    rank: "member",
    joinedAtMs: 100,
    leftAtMs: null,
    ...overrides,
  };
}

function application(id: string, overrides: Partial<ClanApplication> = {}): ClanApplication {
  return {
    id,
    clanId: "clan-active",
    guildId: GUILD,
    applicantId: `applicant-${id}`,
    message: "I would like to join",
    experience: null,
    availability: null,
    playStyle: null,
    status: "pending",
    decidedByUserId: null,
    decisionReason: null,
    expiresAtMs: 1_000,
    createdAtMs: 100,
    updatedAtMs: 100,
    ...overrides,
  };
}

function invitation(id: string, overrides: Partial<ClanInvitation> = {}): ClanInvitation {
  return {
    id,
    clanId: "clan-active",
    guildId: GUILD,
    inviteeId: `invitee-${id}`,
    invitedByUserId: "owner-1",
    intendedRank: "member",
    status: "pending",
    expiresAtMs: 1_000,
    createdAtMs: 100,
    updatedAtMs: 100,
    ...overrides,
  };
}

function history(id: string, createdAtMs: number, retentionExpiresAtMs: number): ClanHistoryEvent {
  return {
    id,
    guildId: GUILD,
    clanId: "clan-active",
    requestId: null,
    event: "membership.join",
    actorUserId: "actor-1",
    reason: null,
    beforeJson: null,
    afterJson: null,
    createdAtMs,
    retentionExpiresAtMs,
  };
}

test(
  "native clans persist configuration and fence request revisions and review-ticket claims",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresClanStore(database);
      assert.equal(await store.readConfig(GUILD), null);
      const initial = config();
      await store.upsertConfig(initial);
      assert.deepEqual(await store.readConfig(GUILD), initial);
      const updated = config({
        enabled: false,
        reviewerRoleIds: ["reviewer-role-2"],
        eligibilityRequiredRoleIds: [],
        localClansMax: null,
        boardEnabled: false,
        boardChannelId: null,
        boardChannelType: null,
        publicLfgAttributionEnabled: false,
        updatedAtMs: 200,
      });
      await store.upsertConfig(updated);
      assert.deepEqual(await store.readConfig(GUILD), updated);
      assert.equal(await store.readConfig("guild-other"), null);

      await store.createRequest(request("request-1"));
      await store.createRequest(
        request("request-2", {
          requesterId: "requester-2",
          status: "changes-requested",
          reviewTicketState: "decision-pending",
          createdAtMs: 200,
          updatedAtMs: 200,
        }),
      );
      await store.createRequest(
        request("request-3", {
          status: "rejected",
          reviewTicketState: "closed",
          createdAtMs: 300,
          updatedAtMs: 400,
          terminalAtMs: 500,
        }),
      );
      await store.createRequest(
        request("request-4", {
          status: "cancelled",
          reviewTicketState: "closed",
          createdAtMs: 400,
          updatedAtMs: 400,
          terminalAtMs: 400,
        }),
      );
      await store.createRequest(
        request("request-5", {
          status: "approved",
          reviewTicketState: "creating",
          createdAtMs: 500,
          updatedAtMs: 1_000,
        }),
      );
      await store.createRequest(
        request("request-6", {
          status: "approved",
          reviewTicketState: "creating",
          createdAtMs: 600,
          updatedAtMs: 900_000,
        }),
      );
      assert.deepEqual(await store.readRequest(GUILD, "request-1"), request("request-1"));
      assert.equal(await store.readRequest("guild-other", "request-1"), null);
      assert.equal((await store.readRequestById("request-1"))?.guildId, GUILD);
      assert.equal(
        (await store.readPendingRequestByRequester(GUILD, "requester-1"))?.id,
        "request-1",
      );
      assert.equal(
        (await store.readPendingRequestByRequester(GUILD, "requester-2"))?.id,
        "request-2",
      );
      assert.equal((await store.readLatestTerminalRequest(GUILD, "requester-1"))?.id, "request-3");
      assert.deepEqual(
        (await store.listRequests(GUILD)).map((entry) => entry.id),
        ["request-6", "request-5", "request-4", "request-3", "request-2", "request-1"],
      );
      assert.deepEqual(
        (await store.listRequests(GUILD, "pending")).map((entry) => entry.id),
        ["request-1"],
      );
      assert.deepEqual(
        (await store.listRequestReviewRecoveries(1_000_000, 2)).map((entry) => entry.id),
        ["request-1", "request-2"],
      );
      assert.deepEqual(
        (await store.listRequestReviewRecoveries(1_000_000, 50)).map((entry) => entry.id),
        ["request-1", "request-2", "request-5"],
      );
      assert.equal((await store.listRequestReviewRecoveries(1_000_000, 0)).length, 1);

      const revised = request("request-1", {
        status: "changes-requested",
        revision: 2,
        reviewerId: "reviewer-1",
        reviewReason: "Clarify roster",
        updatedAtMs: 300,
      });
      const revisions = await Promise.all([
        store.updateRequest(revised, 1),
        store.updateRequest({ ...revised, reviewReason: "Different reason" }, 1),
      ]);
      assert.equal(revisions.filter(Boolean).length, 1);
      assert.equal(await store.updateRequest(revised, 1), false);
      const saved = await store.readRequest(GUILD, "request-1");
      assert.equal(saved?.revision, 2);
      assert.equal(saved?.status, "changes-requested");

      assert.equal(await store.claimRequestReviewTicket(GUILD, "request-1", 2, 300), true);
      assert.equal(await store.claimRequestReviewTicket(GUILD, "request-1", 2, 301), false);
      assert.equal(await store.claimRequestReviewTicket(GUILD, "request-1", 3, 301), false);
      const claimed = await store.readRequest(GUILD, "request-1");
      assert.equal(claimed?.reviewTicketState, "creating");
      assert.equal(claimed?.updatedAtMs, 300);
      assert.equal(
        await store.claimRequestReviewTicket(GUILD, "request-1", 2, 300 + 5 * 60 * 1_000 + 1),
        true,
      );
      assert.equal(
        await store.claimRequestReviewTicket("guild-other", "request-1", 2, 1_000_000),
        false,
      );
    });
  },
);

test(
  "native clans persist memberships, blocks, scheduled lifecycle queries, ownership transfers, and history",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresClanStore(database);
      for (const id of [
        "clan-active",
        "clan-provisioning",
        "clan-archived",
        "clan-deletion",
        "clan-dormant",
        "clan-deleted",
      ]) {
        await store.createRequest(request(`request-${id}`, { requesterId: `requester-${id}` }));
      }
      await store.createRequest(
        request("request-other", { guildId: "guild-other", requesterId: "requester-other" }),
      );
      await store.createClan(clan("clan-active"));
      await store.createClan(
        clan("clan-provisioning", { lifecycleState: "provisioning", createdAtMs: 200 }),
      );
      await store.createClan(
        clan("clan-archived", { lifecycleState: "archived", createdAtMs: 300 }),
      );
      await store.createClan(
        clan("clan-deletion", {
          lifecycleState: "deletion-recovery",
          deletionDueAtMs: 500,
          createdAtMs: 400,
        }),
      );
      await store.createClan(
        clan("clan-dormant", {
          lifecycleState: "plan-dormant",
          createdAtMs: 500,
          updatedAtMs: 500,
        }),
      );
      await store.createClan(
        clan("clan-deleted", {
          lifecycleState: "permanently-deleted",
          permanentlyDeletedAtMs: 600,
          createdAtMs: 600,
          updatedAtMs: 600,
        }),
      );
      await store.createClan(
        clan("clan-other-guild", { guildId: "guild-other", requestId: "request-other" }),
      );
      assert.equal(await store.countCapacityConsumingClans(GUILD), 4);
      assert.equal(await store.countCapacityConsumingClans("guild-other"), 1);
      assert.deepEqual(await store.readClan(GUILD, "clan-active"), clan("clan-active"));
      assert.deepEqual(await store.readClanByRequest("request-clan-active"), clan("clan-active"));
      assert.equal((await store.readClanByResource(GUILD, "role-clan-active"))?.id, "clan-active");
      assert.equal((await store.readClanByResource(GUILD, "text-clan-active"))?.id, "clan-active");
      assert.equal((await store.readClanByResource(GUILD, "voice-clan-active"))?.id, "clan-active");
      assert.equal((await store.readClanByResource(GUILD, "board-clan-active"))?.id, "clan-active");
      assert.equal(await store.readClanByResource("guild-other", "role-clan-active"), null);
      assert.deepEqual(
        (await store.listClans(GUILD)).map((entry) => entry.id),
        [
          "clan-active",
          "clan-provisioning",
          "clan-archived",
          "clan-deletion",
          "clan-dormant",
          "clan-deleted",
        ],
      );

      const degraded = {
        ...clan("clan-active"),
        lifecycleState: "degraded" as const,
        operation: "repair",
        degradedReason: "Missing role",
        updatedAtMs: 700,
      };
      await store.updateClan(degraded);
      assert.deepEqual(await store.readClan(GUILD, "clan-active"), degraded);
      assert.deepEqual(
        (await store.listScheduledClans(2)).map((entry) => entry.id),
        ["clan-other-guild", "clan-archived"],
      );
      assert.deepEqual(
        (await store.listScheduledClans(0)).map((entry) => entry.id),
        ["clan-other-guild"],
      );
      assert.deepEqual(
        (await store.listDueDeletionClans(1_000, 50)).map((entry) => entry.id),
        ["clan-deletion"],
      );
      assert.deepEqual(await store.listDueDeletionClans(499, 50), []);

      await store.createMembership(membership("clan-active", "owner-1", { rank: "owner" }));
      await store.createMembership(
        membership("clan-active", "officer-1", { rank: "officer", joinedAtMs: 200 }),
      );
      await store.createMembership(
        membership("clan-active", "member-1", { joinedAtMs: 300, leftAtMs: 350 }),
      );
      assert.equal((await store.readActiveMembership(GUILD, "owner-1"))?.rank, "owner");
      assert.equal(await store.readActiveMembership(GUILD, "member-1"), null);
      assert.deepEqual(
        (await store.listActiveMemberships("clan-active")).map((entry) => entry.userId),
        ["owner-1", "officer-1"],
      );
      const rejoined = membership("clan-active", "member-1", { joinedAtMs: 400 });
      await store.createMembership(rejoined);
      assert.deepEqual(await store.readActiveMembership(GUILD, "member-1"), rejoined);
      assert.deepEqual(
        (await store.listActiveMemberships("clan-active")).map((entry) => entry.userId),
        ["owner-1", "officer-1", "member-1"],
      );
      await store.updateMembership({ ...rejoined, rank: "officer", joinedAtMs: 400 });
      assert.equal((await store.readActiveMembership(GUILD, "member-1"))?.rank, "officer");
      await assert.rejects(
        store.createMembership(membership("clan-active", "owner-1", { rank: "owner" })),
        matchesError(/clan_memberships_pkey|duplicate key/i),
      );

      const blocks: ClanMembershipBlock[] = [
        {
          id: "block-1",
          clanId: "clan-active",
          guildId: GUILD,
          userId: "member-1",
          reason: "Cooling off",
          createdByUserId: "owner-1",
          createdAtMs: 100,
          expiresAtMs: 1_000,
          liftedAtMs: null,
          liftedByUserId: null,
        },
        {
          id: "block-2",
          clanId: "clan-active",
          guildId: GUILD,
          userId: "member-1",
          reason: "Renewed block",
          createdByUserId: "owner-1",
          createdAtMs: 300,
          expiresAtMs: 2_000,
          liftedAtMs: null,
          liftedByUserId: null,
        },
        {
          id: "block-lifted",
          clanId: "clan-active",
          guildId: GUILD,
          userId: "member-2",
          reason: "Lifted",
          createdByUserId: "owner-1",
          createdAtMs: 100,
          expiresAtMs: 3_000,
          liftedAtMs: 200,
          liftedByUserId: "owner-1",
        },
        {
          id: "block-expired",
          clanId: "clan-active",
          guildId: GUILD,
          userId: "member-3",
          reason: "Expired",
          createdByUserId: "owner-1",
          createdAtMs: 100,
          expiresAtMs: 500,
          liftedAtMs: null,
          liftedByUserId: null,
        },
      ];
      for (const block of blocks) await store.createMembershipBlock(block);
      assert.deepEqual(
        await store.readActiveMembershipBlock("clan-active", "member-1", 500),
        blocks[1],
      );
      assert.equal(
        (await store.readActiveMembershipBlock("clan-active", "member-1", 2_000))?.id,
        "block-2",
      );
      assert.equal(await store.readActiveMembershipBlock("clan-active", "member-1", 2_001), null);
      assert.equal(await store.readActiveMembershipBlock("clan-active", "member-2", 500), null);
      assert.equal(
        (await store.readActiveMembershipBlock("clan-active", "member-3", 500))?.id,
        "block-expired",
      );
      assert.equal(await store.readActiveMembershipBlock("clan-active", "member-3", 501), null);

      const transfer: ClanOwnershipTransfer = {
        id: "transfer-1",
        clanId: "clan-active",
        guildId: GUILD,
        fromUserId: "owner-1",
        toUserId: "officer-1",
        status: "pending",
        createdAtMs: 100,
        expiresAtMs: 1_000,
        resolvedAtMs: null,
      };
      await store.createOwnershipTransfer(transfer);
      assert.deepEqual(await store.readOwnershipTransfer(GUILD, transfer.id), transfer);
      await store.updateOwnershipTransfer({
        ...transfer,
        status: "accepted",
        resolvedAtMs: 500,
      });
      assert.equal((await store.readOwnershipTransfer(GUILD, transfer.id))?.status, "accepted");

      for (const event of [
        history("history-1", 100, 1_000),
        history("history-2", 200, 2_000),
        history("history-3", 300, 3_000),
      ]) {
        await store.appendHistory(event);
      }
      assert.deepEqual(
        (await store.listHistory(GUILD, "clan-active", 2)).map((entry) => entry.id),
        ["history-3", "history-2"],
      );
      assert.equal((await store.listHistory(GUILD, "clan-active", 0)).length, 1);
      assert.equal(await store.purgeExpiredHistory(1_500, 10), 1);
      assert.deepEqual(
        (await store.listHistory(GUILD, "clan-active", 10)).map((entry) => entry.id),
        ["history-3", "history-2"],
      );
      assert.equal(await store.purgeExpiredHistory(4_000, 10), 2);
      assert.deepEqual(await store.listHistory(GUILD, "clan-active", 10), []);
    });
  },
);

test(
  "native clan applications and invitations claim exactly once and expire only when due",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresClanStore(database);
      await store.createRequest(request("request-clan-active"));
      await store.createClan(clan("clan-active"));
      await store.createApplication(application("application-1"));
      await store.createApplication(
        application("application-2", { expiresAtMs: 2_000, createdAtMs: 200 }),
      );
      await store.createApplication(
        application("application-3", { expiresAtMs: 5_000, createdAtMs: 300 }),
      );
      await store.createApplication(
        application("application-4", { expiresAtMs: 500, createdAtMs: 400 }),
      );
      assert.deepEqual(
        await store.readApplication(GUILD, "application-1"),
        application("application-1"),
      );
      assert.equal(await store.readApplication("guild-other", "application-1"), null);
      assert.deepEqual(
        (await store.listDueApplications(1_500, 10)).map((entry) => entry.id),
        ["application-4", "application-1"],
      );
      assert.equal((await store.listDueApplications(1_500, 1)).length, 1);
      assert.equal(await store.expireApplication(GUILD, "application-1", 1_500), true);
      assert.equal(await store.expireApplication(GUILD, "application-1", 1_500), false);
      assert.equal((await store.readApplication(GUILD, "application-1"))?.status, "expired");
      assert.equal(await store.expireApplication(GUILD, "application-2", 1_500), false);
      assert.equal(await store.claimApplication(GUILD, "application-2", 1_500), true);
      assert.equal(await store.claimApplication(GUILD, "application-2", 1_500), false);
      assert.equal((await store.readApplication(GUILD, "application-2"))?.status, "accepting");
      assert.equal(await store.claimApplication("guild-other", "application-3", 1_500), false);
      assert.equal(await store.claimApplication(GUILD, "application-4", 1_500), false);
      const applicationClaims = await Promise.all([
        store.claimApplication(GUILD, "application-3", 1_500),
        store.claimApplication(GUILD, "application-3", 1_500),
      ]);
      assert.equal(applicationClaims.filter(Boolean).length, 1);
      await store.updateApplication({
        ...application("application-2"),
        status: "accepted",
        decidedByUserId: "owner-1",
        decisionReason: "Welcome",
        updatedAtMs: 2_000,
      });
      assert.equal((await store.readApplication(GUILD, "application-2"))?.status, "accepted");

      await store.createInvitation(invitation("invitation-1"));
      await store.createInvitation(
        invitation("invitation-2", { expiresAtMs: 2_000, createdAtMs: 200 }),
      );
      await store.createInvitation(
        invitation("invitation-3", { expiresAtMs: 5_000, createdAtMs: 300 }),
      );
      assert.deepEqual(
        await store.readInvitation(GUILD, "invitation-1"),
        invitation("invitation-1"),
      );
      assert.equal(await store.readInvitation("guild-other", "invitation-1"), null);
      assert.deepEqual(
        (await store.listDueInvitations(1_500, 10)).map((entry) => entry.id),
        ["invitation-1"],
      );
      assert.equal(await store.expireInvitation(GUILD, "invitation-1", 1_500), true);
      assert.equal(await store.expireInvitation(GUILD, "invitation-2", 1_500), false);
      assert.equal(await store.claimInvitation(GUILD, "invitation-2", 1_500), true);
      assert.equal(await store.claimInvitation(GUILD, "invitation-2", 1_500), false);
      const invitationClaims = await Promise.all([
        store.claimInvitation(GUILD, "invitation-3", 1_500),
        store.claimInvitation(GUILD, "invitation-3", 1_500),
      ]);
      assert.equal(invitationClaims.filter(Boolean).length, 1);
      assert.equal((await store.readInvitation(GUILD, "invitation-3"))?.status, "accepting");
      await store.updateInvitation({
        ...invitation("invitation-3"),
        status: "accepted",
        updatedAtMs: 2_000,
      });
      assert.equal((await store.readInvitation(GUILD, "invitation-3"))?.status, "accepted");
    });
  },
);

test(
  "native clan workflow retention purges only terminal records past retention",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresClanStore(database);
      const now = 31_536_001_000;
      await store.createRequest(
        request("request-clan-active", { status: "approved", requesterId: "clan-requester" }),
      );
      await store.createClan(clan("clan-active"));
      await store.createRequest(
        request("request-rejected", {
          status: "rejected",
          terminalAtMs: 100,
          retentionExpiresAtMs: 1_000,
        }),
      );
      await store.createRequest(
        request("request-cancelled", {
          status: "cancelled",
          terminalAtMs: 100,
          retentionExpiresAtMs: 1_000,
        }),
      );
      await store.createRequest(
        request("request-pending", {
          status: "pending",
          retentionExpiresAtMs: 1_000,
        }),
      );
      await store.createRequest(
        request("request-future", {
          status: "rejected",
          terminalAtMs: 100,
          retentionExpiresAtMs: now + 1_000,
        }),
      );
      await store.createRequest(
        request("request-unbounded", {
          status: "cancelled",
          terminalAtMs: 100,
          retentionExpiresAtMs: null,
        }),
      );
      await database.execute(
        `INSERT INTO clan_change_requests
           (id, clan_id, guild_id, kind, status, payload_json, requested_by_user_id, created_at_ms, updated_at_ms, retention_expires_at_ms)
         VALUES
           ('change-1','clan-active',$1,'identity','approved','{}','actor-1',100,100,1000),
           ('change-2','clan-active',$1,'identity','approved','{}','actor-1',100,100,NULL),
           ('change-3','clan-active',$1,'identity','approved','{}','actor-1',100,100,$2)`,
        [GUILD, now + 1_000],
      );
      await store.createApplication(
        application("application-purged", { status: "accepted", updatedAtMs: 0 }),
      );
      await store.createApplication(
        application("application-pending", { status: "pending", updatedAtMs: 0 }),
      );
      await store.createApplication(
        application("application-recent", { status: "accepted", updatedAtMs: 5_000 }),
      );
      await store.createInvitation(
        invitation("invitation-purged", { status: "rejected", updatedAtMs: 0 }),
      );
      await store.createInvitation(
        invitation("invitation-pending", { status: "pending", updatedAtMs: 0 }),
      );
      await store.createInvitation(
        invitation("invitation-recent", { status: "rejected", updatedAtMs: 5_000 }),
      );

      assert.equal(await store.purgeExpiredWorkflowRecords(now, 3), 3);
      assert.equal(await store.readRequest(GUILD, "request-rejected"), null);
      assert.equal(await store.readRequest(GUILD, "request-cancelled"), null);
      assert.ok(await store.readRequest(GUILD, "request-pending"));
      assert.ok(await store.readRequest(GUILD, "request-future"));
      assert.ok(await store.readRequest(GUILD, "request-unbounded"));
      assert.equal(
        (
          await database.query<{ count: number }>(
            "SELECT COUNT(*)::int AS count FROM clan_change_requests WHERE guild_id = $1",
            [GUILD],
          )
        )[0]?.count,
        2,
      );

      assert.equal(await store.purgeExpiredWorkflowRecords(now, 10), 2);
      assert.equal(await store.readApplication(GUILD, "application-purged"), null);
      assert.ok(await store.readApplication(GUILD, "application-pending"));
      assert.ok(await store.readApplication(GUILD, "application-recent"));
      assert.equal(await store.readInvitation(GUILD, "invitation-purged"), null);
      assert.ok(await store.readInvitation(GUILD, "invitation-pending"));
      assert.ok(await store.readInvitation(GUILD, "invitation-recent"));
      assert.equal(
        (
          await database.query<{ count: number }>(
            "SELECT COUNT(*)::int AS count FROM clan_change_requests WHERE guild_id = $1",
            [GUILD],
          )
        )[0]?.count,
        2,
      );
    });
  },
);
