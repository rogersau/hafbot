import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresTicketStore } from "../src/runtime/postgres/postgres-ticket-store";
import {
  TicketCreationLimitError,
  TicketPersistenceError,
  openTicket,
} from "../src/services/tickets/open-ticket";
import type { TicketServiceOptions } from "../src/services/ticket-service";
import type {
  TicketInstance,
  TicketPanelConfig,
  TicketTemplateReply,
  TicketTypeConfig,
} from "../src/types";
import { withFreshPostgres } from "./support/postgres";

const postgresOnly = {
  skip: process.env.TEST_POSTGRES_URL ? false : "TEST_POSTGRES_URL is not configured",
};

const GUILD = "guild-tickets";

function matchesError(pattern: RegExp) {
  return (error: unknown) => pattern.test(errorMessages(error).join(" "));
}

function errorMessages(error: unknown): string[] {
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
  return messages;
}

function ticketType(overrides: Partial<TicketTypeConfig> = {}): TicketTypeConfig {
  return {
    id: "general",
    label: "General",
    emoji: null,
    buttonStyle: "primary",
    supportRoleId: "role-support",
    allowedCreatorRoleIds: [],
    channelNamePrefix: "ticket",
    questions: [],
    responseRules: [],
    anonymousSupportEnabled: false,
    staffDiscussionThreadEnabled: false,
    ticketHistoryPromptVisibility: "off",
    participantManagementEnabled: false,
    limitExclusion: false,
    mentionSupportRole: false,
    ...overrides,
  };
}

function panel(overrides: Partial<TicketPanelConfig> = {}): TicketPanelConfig {
  return {
    guildId: GUILD,
    panelId: "main",
    panelName: "Main panel",
    panelChannelId: "panel-channel",
    categoryChannelId: "category",
    transcriptChannelId: "transcript-channel",
    panelEmoji: "🎫",
    panelTitle: "Support",
    panelDescription: "Open a ticket",
    panelFooter: "Footer",
    panelColor: 0x5865f2,
    panelMessageId: null,
    ticketCreationLimit: null,
    ticketLimitRejectionMessage: null,
    enableTicketClaiming: true,
    aiTranscriptSummariesEnabled: false,
    ticketTypes: [ticketType()],
    ...overrides,
  };
}

function instance(channelId: string, overrides: Partial<TicketInstance> = {}): TicketInstance {
  return {
    guildId: GUILD,
    channelId,
    panelId: "main",
    ticketTypeId: "general",
    ticketTypeLabel: "General",
    openerUserId: "user-1",
    supportRoleId: "role-support",
    status: "open",
    answers: [{ questionId: "ign", label: "In-game Name", value: "Alice" }],
    openedAtMs: 100,
    closedAtMs: null,
    closedByUserId: null,
    transcriptMessageId: null,
    staffThreadId: null,
    claimedByUserId: null,
    claimedAtMs: null,
    openingMessageId: null,
    ...overrides,
  };
}

test(
  "native tickets persist panel configuration, serialize ticket numbers, and enforce open-ticket limits",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresTicketStore(database);
      assert.equal(await store.readTicketPanelConfig(GUILD), null);
      assert.deepEqual(await store.listTicketPanelConfigs(GUILD), []);

      const main = panel();
      const secondary = panel({
        panelId: "secondary",
        panelName: "Secondary panel",
        panelChannelId: "panel-secondary",
        ticketTypes: [ticketType({ id: "feedback", label: "Feedback" })],
      });
      const otherGuild = panel({ guildId: "guild-other" });
      await store.upsertTicketPanelConfig(main);
      await store.upsertTicketPanelConfig(secondary);
      await store.upsertTicketPanelConfig(otherGuild);
      assert.deepEqual(await store.readTicketPanelConfig(GUILD), main);
      assert.deepEqual(await store.readTicketPanelConfigById(GUILD, "secondary"), secondary);
      assert.deepEqual(
        (await store.listTicketPanelConfigs(GUILD)).map((saved) => saved.panelId),
        ["main", "secondary"],
      );

      const updated = panel({
        panelName: "Main renamed",
        ticketCreationLimit: 1,
        ticketLimitRejectionMessage: "You already have an open ticket.",
        enableTicketClaiming: false,
        ticketTypes: [ticketType(), ticketType({ id: "feedback", limitExclusion: true })],
      });
      await store.upsertTicketPanelConfig(updated);
      assert.deepEqual(await store.readTicketPanelConfig(GUILD), updated);
      await assert.rejects(
        store.upsertTicketPanelConfig(
          panel({ panelId: "duplicate-name", panelName: "Main renamed" }),
        ),
        matchesError(/duplicate key value violates unique constraint|ticket_panels_unique_name/i),
      );

      const numbers = await Promise.all(
        Array.from({ length: 16 }, () => store.reserveNextTicketNumber(GUILD)),
      );
      assert.deepEqual(
        [...numbers].sort((left, right) => left - right),
        Array.from({ length: 16 }, (_, index) => index + 1),
      );
      assert.equal(await store.reserveNextTicketNumber("guild-other"), 1);
      assert.equal(await store.reserveNextTicketNumber(GUILD), 17);

      await store.createTicketInstance(instance("channel-general"));
      await store.createTicketInstance(
        instance("channel-feedback", { ticketTypeId: "feedback", openedAtMs: 110 }),
      );
      await store.createTicketInstance(
        instance("channel-closed", {
          status: "closed",
          closedAtMs: 120,
          closedByUserId: "staff-1",
          openedAtMs: 120,
        }),
      );
      await store.createTicketInstance(
        instance("channel-other-user", { openerUserId: "user-2", openedAtMs: 130 }),
      );
      assert.equal(await store.countOpenTicketsByUser(GUILD, "user-1"), 1);
      assert.equal(await store.countOpenTicketsByUser(GUILD, "user-2"), 1);
      assert.equal(await store.countOpenTicketsForPanel(GUILD, "main"), 3);
      assert.deepEqual(
        await store.readOpenTicketByChannel(GUILD, "channel-general"),
        instance("channel-general"),
      );
      assert.equal(await store.readOpenTicketByChannel(GUILD, "channel-closed"), null);

      const beforeDelete = await database.query<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM ticket_instances",
      );
      assert.equal(beforeDelete[0]?.count, 4);
      await assert.rejects(
        store.deleteTicketPanelConfig(GUILD, "main"),
        /Cannot delete a ticket panel while it has open tickets/,
      );
      for (const channelId of ["channel-general", "channel-feedback", "channel-other-user"]) {
        await store.closeTicketInstance({
          guildId: GUILD,
          channelId,
          closedByUserId: "staff-1",
          closedAtMs: 200,
          transcriptMessageId: `transcript-${channelId}`,
        });
      }
      await store.deleteTicketPanelConfig(GUILD, "main");
      assert.equal(await store.readTicketPanelConfigById(GUILD, "main"), null);
      assert.deepEqual(
        (await store.listTicketPanelConfigs(GUILD)).map((saved) => saved.panelId),
        ["secondary"],
      );
    });
  },
);

test(
  "native ticket instances keep claim, close, staff-thread, and pagination state coherent",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresTicketStore(database);
      await store.createTicketInstance(
        instance("channel-open", { staffThreadId: "thread-open", openedAtMs: 100 }),
      );
      await store.createTicketInstance(
        instance("channel-secondary", { panelId: "secondary", openedAtMs: 200 }),
      );
      for (const [channelId, openedAtMs] of [
        ["channel-closed-1", 300],
        ["channel-closed-2", 400],
        ["channel-closed-3", 500],
      ] as const) {
        await store.createTicketInstance(
          instance(channelId, {
            status: "closed",
            openerUserId: "user-2",
            openedAtMs,
            closedAtMs: openedAtMs + 10,
            closedByUserId: "staff-2",
            transcriptMessageId: `transcript-${channelId}`,
          }),
        );
      }
      await store.createTicketInstance(
        instance("channel-other-guild", { guildId: "guild-other", openedAtMs: 600 }),
      );

      assert.equal(
        (await store.readOpenTicketByChannel(GUILD, "channel-open"))?.staffThreadId,
        "thread-open",
      );
      assert.equal(
        (await store.readOpenTicketByStaffThread(GUILD, "thread-open"))?.channelId,
        "channel-open",
      );
      await store.updateTicketClaim({
        guildId: GUILD,
        channelId: "channel-open",
        claimedByUserId: "staff-1",
        claimedAtMs: 50,
      });
      await store.updateTicketOpeningMessageId({
        guildId: GUILD,
        channelId: "channel-open",
        openingMessageId: "opening-1",
      });
      assert.deepEqual(
        await store.readOpenTicketByChannel(GUILD, "channel-open"),
        instance("channel-open", {
          staffThreadId: "thread-open",
          claimedByUserId: "staff-1",
          claimedAtMs: 50,
          openingMessageId: "opening-1",
        }),
      );

      await store.closeTicketInstance({
        guildId: GUILD,
        channelId: "channel-open",
        closedByUserId: "admin-1",
        closedAtMs: 700,
        transcriptMessageId: "transcript-open",
      });
      assert.equal(await store.readOpenTicketByChannel(GUILD, "channel-open"), null);
      assert.equal(await store.readOpenTicketByStaffThread(GUILD, "thread-open"), null);
      await store.closeTicketInstance({
        guildId: GUILD,
        channelId: "channel-open",
        closedByUserId: "admin-1",
        closedAtMs: 700,
        transcriptMessageId: "transcript-open",
      });
      await assert.rejects(
        store.closeTicketInstance({
          guildId: GUILD,
          channelId: "channel-open",
          closedByUserId: "admin-1",
          closedAtMs: 701,
          transcriptMessageId: "transcript-open",
        }),
        /No open ticket found/,
      );
      await store.updateTicketClaim({
        guildId: GUILD,
        channelId: "channel-open",
        claimedByUserId: "staff-2",
        claimedAtMs: 800,
      });
      const closed = await database.query<{ claimedByUserId: string | null }>(
        `SELECT claimed_by_user_id AS "claimedByUserId"
         FROM ticket_instances WHERE guild_id = $1 AND channel_id = $2`,
        [GUILD, "channel-open"],
      );
      assert.equal(closed[0]?.claimedByUserId, "staff-1");

      const firstPage = await store.listClosedTicketInstances({
        guildId: GUILD,
        limit: 1,
        beforeOpenedAtMs: null,
      });
      assert.deepEqual(
        firstPage.tickets.map((ticket) => ticket.channelId),
        ["channel-closed-3"],
      );
      assert.equal(firstPage.total, 4);
      assert.equal(firstPage.nextCursor, 500);
      const secondPage = await store.listClosedTicketInstances({
        guildId: GUILD,
        limit: 1,
        beforeOpenedAtMs: firstPage.nextCursor,
      });
      assert.deepEqual(
        secondPage.tickets.map((ticket) => ticket.channelId),
        ["channel-closed-2"],
      );
      assert.equal(secondPage.total, 4);
      assert.equal(secondPage.nextCursor, 400);
      const mainPanel = await store.listClosedTicketInstances({
        guildId: GUILD,
        panelId: "main",
        limit: 10,
        beforeOpenedAtMs: null,
      });
      assert.deepEqual(
        mainPanel.tickets.map((ticket) => ticket.channelId),
        ["channel-closed-3", "channel-closed-2", "channel-closed-1", "channel-open"],
      );
      assert.equal(mainPanel.total, 4);

      const memberHistory = await store.listMemberTicketHistory({
        guildId: GUILD,
        openerUserId: "user-1",
        excludeChannelId: "channel-secondary",
        limit: 10,
        beforeOpenedAtMs: null,
      });
      assert.deepEqual(
        memberHistory.tickets.map((ticket) => ticket.channelId),
        ["channel-open"],
      );
      assert.equal(memberHistory.total, 1);
      const allMemberHistory = await store.listMemberTicketHistory({
        guildId: GUILD,
        openerUserId: "user-1",
        limit: 1,
        beforeOpenedAtMs: null,
      });
      assert.deepEqual(
        allMemberHistory.tickets.map((ticket) => ticket.channelId),
        ["channel-secondary"],
      );
      assert.equal(allMemberHistory.total, 2);
      assert.equal(allMemberHistory.nextCursor, 200);

      await store.updateTicketInstanceStaffThreadId({
        guildId: GUILD,
        channelId: "channel-secondary",
        staffThreadId: "thread-secondary",
      });
      assert.equal(
        (await store.readOpenTicketByStaffThread(GUILD, "thread-secondary"))?.channelId,
        "channel-secondary",
      );
      await store.deleteTicketInstance({ guildId: GUILD, channelId: "channel-open" });
      await store.deleteTicketInstance({ guildId: GUILD, channelId: "channel-open" });
      assert.equal(await store.readOpenTicketByChannel(GUILD, "channel-open"), null);
    });
  },
);

test(
  "native ticket participants and notification leases stay atomic under concurrency and injected failures",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresTicketStore(database);
      const body = {
        guildId: GUILD,
        ticketChannelId: "channel-participants",
        ticketTypeId: "general",
        userId: "user-1",
        addedByUserId: "staff-1",
        addedAtMs: 100,
      };
      const added = await Promise.all([
        store.addTicketParticipant(body),
        store.addTicketParticipant(body),
      ]);
      assert.equal(added.filter((result) => result.created).length, 1);
      assert.equal(added[0]?.eventId, added[1]?.eventId);
      const participant = await store.readTicketParticipant(
        GUILD,
        "channel-participants",
        "user-1",
      );
      assert.deepEqual(participant, {
        guildId: GUILD,
        ticketChannelId: "channel-participants",
        userId: "user-1",
        addedEventId: added[0]?.eventId,
        addedByUserId: "staff-1",
        addedAtMs: 100,
      });
      const events = await store.listTicketParticipantEvents(GUILD, "channel-participants");
      assert.equal(events.length, 1);
      assert.deepEqual(events[0], {
        id: added[0]?.eventId,
        guildId: GUILD,
        ticketChannelId: "channel-participants",
        ticketTypeId: "general",
        action: "participant-added",
        targetUserId: "user-1",
        actorUserId: "staff-1",
        createdAtMs: 100,
        notificationState: "pending",
        notificationClaimedAtMs: null,
      });

      const claims = await Promise.all([
        store.claimTicketParticipantNotification(events[0]!.id, 1_000),
        store.claimTicketParticipantNotification(events[0]!.id, 1_000),
      ]);
      assert.equal(claims.filter(Boolean).length, 1);
      await store.completeTicketParticipantNotification(events[0]!.id, 999);
      assert.equal(
        (
          await store.readLatestTicketParticipantEvent({
            guildId: GUILD,
            ticketChannelId: "channel-participants",
            targetUserId: "user-1",
            action: "participant-added",
          })
        )?.notificationState,
        "delivering",
      );
      await store.completeTicketParticipantNotification(events[0]!.id, 1_000);
      const delivered = await store.readLatestTicketParticipantEvent({
        guildId: GUILD,
        ticketChannelId: "channel-participants",
        targetUserId: "user-1",
        action: "participant-added",
      });
      assert.equal(delivered?.notificationState, "delivered");
      assert.equal(delivered?.notificationClaimedAtMs, null);
      assert.equal(await store.claimTicketParticipantNotification(events[0]!.id, 2_000), false);

      await store.addTicketParticipant({
        ...body,
        userId: "user-2",
        addedByUserId: "staff-2",
        addedAtMs: 200,
      });
      const secondEvent = await store.readLatestTicketParticipantEvent({
        guildId: GUILD,
        ticketChannelId: "channel-participants",
        targetUserId: "user-2",
        action: "participant-added",
      });
      assert.equal(await store.claimTicketParticipantNotification(secondEvent!.id, 2_000), true);
      assert.equal(await store.claimTicketParticipantNotification(secondEvent!.id, 2_000), false);
      assert.equal(await store.claimTicketParticipantNotification(secondEvent!.id, 122_001), true);
      await store.releaseTicketParticipantNotification(secondEvent!.id, 122_001);
      assert.equal(
        (
          await store.readLatestTicketParticipantEvent({
            guildId: GUILD,
            ticketChannelId: "channel-participants",
            targetUserId: "user-2",
            action: "participant-added",
          })
        )?.notificationState,
        "pending",
      );
      assert.equal(await store.claimTicketParticipantNotification(secondEvent!.id, 200_000), true);
      await store.completeTicketParticipantNotification(secondEvent!.id, 200_000);

      await database.execute(`
        CREATE FUNCTION haf_test_reject_ticket_participant() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.target_user_id = 'rollback-user' THEN
            RAISE EXCEPTION 'injected ticket participant failure';
          END IF;
          RETURN NEW;
        END;
        $$
      `);
      await database.execute(`
        CREATE TRIGGER haf_test_reject_ticket_participant
        BEFORE INSERT ON ticket_participant_events
        FOR EACH ROW EXECUTE FUNCTION haf_test_reject_ticket_participant()
      `);
      try {
        await assert.rejects(
          store.addTicketParticipant({
            ...body,
            userId: "rollback-user",
            addedAtMs: 300,
          }),
          /injected ticket participant failure/,
        );
      } finally {
        await database.execute(
          "DROP TRIGGER haf_test_reject_ticket_participant ON ticket_participant_events",
        );
        await database.execute("DROP FUNCTION haf_test_reject_ticket_participant()");
      }
      assert.equal(
        await store.readTicketParticipant(GUILD, "channel-participants", "rollback-user"),
        null,
      );
      assert.equal((await store.listTicketParticipants(GUILD, "channel-participants")).length, 2);
      const createdAfterRollback = await store.addTicketParticipant({
        ...body,
        userId: "rollback-user",
        addedAtMs: 300,
      });
      assert.equal(createdAfterRollback.created, true);
      assert.equal((await store.listTicketParticipants(GUILD, "channel-participants")).length, 3);

      const removals = await Promise.all([
        store.removeTicketParticipant({
          guildId: GUILD,
          ticketChannelId: "channel-participants",
          ticketTypeId: "general",
          userId: "user-2",
          removedByUserId: "staff-3",
          removedAtMs: 400,
        }),
        store.removeTicketParticipant({
          guildId: GUILD,
          ticketChannelId: "channel-participants",
          ticketTypeId: "general",
          userId: "user-2",
          removedByUserId: "staff-3",
          removedAtMs: 400,
        }),
      ]);
      assert.equal(removals.filter((result) => result.removed).length, 1);
      assert.equal(removals[0]?.eventId, removals[1]?.eventId);
      assert.equal(
        (
          await store.readLatestTicketParticipantEvent({
            guildId: GUILD,
            ticketChannelId: "channel-participants",
            targetUserId: "user-2",
            action: "participant-removed",
          })
        )?.id,
        removals[0]?.eventId,
      );
      assert.deepEqual(
        (await store.listTicketParticipants(GUILD, "channel-participants")).map(
          (entry) => entry.userId,
        ),
        ["user-1", "rollback-user"],
      );
    });
  },
);

test(
  "native ticket deliveries fence leases, staff messages, and template replies",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresTicketStore(database);
      const delivery = {
        guildId: GUILD,
        channelId: "channel-claim",
        claimedByUserId: "staff-1",
        claimedAtMs: 100,
        phase: "announcement" as const,
        leaseUntilMs: 1_100,
        nowMs: 100,
      };
      assert.equal(await store.claimTicketClaimDelivery(delivery), true);
      assert.equal(await store.claimTicketClaimDelivery({ ...delivery, nowMs: 101 }), false);
      const raced = { ...delivery, channelId: "channel-claim-race" };
      const claims = await Promise.all([
        store.claimTicketClaimDelivery(raced),
        store.claimTicketClaimDelivery(raced),
      ]);
      assert.equal(claims.filter(Boolean).length, 1);
      await store.completeTicketClaimDelivery({ ...delivery, leaseUntilMs: 1_099 });
      assert.equal(
        (
          await database.query<{ state: string; lease_until_ms: number | null }>(
            "SELECT state, lease_until_ms FROM ticket_claim_deliveries WHERE guild_id = $1 AND channel_id = $2",
            [GUILD, "channel-claim"],
          )
        )[0]?.state,
        "delivering",
      );
      await store.completeTicketClaimDelivery(delivery);
      assert.deepEqual(
        (
          await database.query<{ state: string; lease_until_ms: number | null }>(
            "SELECT state, lease_until_ms FROM ticket_claim_deliveries WHERE guild_id = $1 AND channel_id = $2",
            [GUILD, "channel-claim"],
          )
        )[0],
        { state: "delivered", lease_until_ms: null },
      );
      assert.equal(await store.claimTicketClaimDelivery({ ...delivery, nowMs: 5_000 }), false);

      const releasable = { ...delivery, channelId: "channel-claim-release" };
      assert.equal(await store.claimTicketClaimDelivery(releasable), true);
      await store.releaseTicketClaimDelivery(releasable);
      assert.equal(await store.claimTicketClaimDelivery({ ...releasable, nowMs: 200 }), true);

      const expiring = {
        ...delivery,
        channelId: "channel-claim-expiring",
        nowMs: 100,
        leaseUntilMs: 200,
      };
      assert.equal(await store.claimTicketClaimDelivery(expiring), true);
      assert.equal(
        await store.claimTicketClaimDelivery({ ...expiring, nowMs: 250, leaseUntilMs: 1_250 }),
        true,
      );
      await store.completeTicketClaimDelivery({ ...expiring, leaseUntilMs: 200 });
      assert.equal(
        (
          await database.query<{ state: string; lease_until_ms: number | null }>(
            "SELECT state, lease_until_ms FROM ticket_claim_deliveries WHERE guild_id = $1 AND channel_id = $2",
            [GUILD, "channel-claim-expiring"],
          )
        )[0]?.state,
        "delivering",
      );
      await store.completeTicketClaimDelivery({ ...expiring, leaseUntilMs: 1_250 });
      await store.createTicketInstance(instance("channel-claim-delete"));
      assert.equal(
        await store.claimTicketClaimDelivery({
          ...delivery,
          channelId: "channel-claim-delete",
        }),
        true,
      );
      await store.deleteTicketInstance({ guildId: GUILD, channelId: "channel-claim-delete" });
      assert.equal(
        (
          await database.query<{ count: number }>(
            "SELECT COUNT(*)::int AS count FROM ticket_claim_deliveries WHERE guild_id = $1 AND channel_id = $2",
            [GUILD, "channel-claim-delete"],
          )
        )[0]?.count,
        0,
      );

      const staffMessage = {
        guildId: GUILD,
        ticketChannelId: "ticket-channel",
        staffThreadId: "staff-thread",
        staffMessageId: "staff-message",
        staffUserId: "staff-1",
        staffDisplayName: "Staff One",
        content: "hello",
        createdAtMs: 1_000,
      };
      assert.equal(await store.claimStaffMessageDelivery(staffMessage), true);
      assert.equal(
        await store.claimStaffMessageDelivery({ ...staffMessage, createdAtMs: 2_000 }),
        false,
      );
      const staffRace = { ...staffMessage, staffMessageId: "staff-message-race" };
      const staffClaims = await Promise.all([
        store.claimStaffMessageDelivery(staffRace),
        store.claimStaffMessageDelivery(staffRace),
      ]);
      assert.equal(staffClaims.filter(Boolean).length, 1);
      assert.equal(
        await store.claimStaffMessageDelivery({
          ...staffMessage,
          createdAtMs: 1_000 + 2 * 60 * 1_000 + 1,
        }),
        true,
      );
      await store.completeStaffMessageDelivery({
        ...staffMessage,
        botMessageId: "bot-message",
        claimedAtMs: 1_000,
      });
      assert.equal(
        await store.readStaffMessageMapping({
          guildId: GUILD,
          ticketChannelId: "ticket-channel",
          botMessageId: "bot-message",
        }),
        null,
      );
      await store.completeStaffMessageDelivery({
        ...staffMessage,
        botMessageId: "bot-message",
        claimedAtMs: 1_000 + 2 * 60 * 1_000 + 1,
      });
      assert.deepEqual(
        await store.readStaffMessageMapping({
          guildId: GUILD,
          ticketChannelId: "ticket-channel",
          botMessageId: "bot-message",
        }),
        { staffUserId: "staff-1", staffDisplayName: "Staff One" },
      );
      await store.updateStaffMessageMapping({
        guildId: GUILD,
        staffThreadId: "staff-thread",
        staffMessageId: "staff-message",
        staffDisplayName: "Staff Renamed",
        content: "updated",
      });
      assert.deepEqual(
        await store.readStaffMessageMappingByStaffMessage({
          guildId: GUILD,
          staffThreadId: "staff-thread",
          staffMessageId: "staff-message",
        }),
        {
          ticketChannelId: "ticket-channel",
          botMessageId: "bot-message",
          staffUserId: "staff-1",
          staffDisplayName: "Staff Renamed",
          content: "updated",
        },
      );
      await store.releaseStaffMessageDelivery({
        ...staffMessage,
        claimedAtMs: 1_000 + 2 * 60 * 1_000 + 1,
      });
      assert.ok(
        await store.readStaffMessageMappingByStaffMessage({
          guildId: GUILD,
          staffThreadId: "staff-thread",
          staffMessageId: "staff-message",
        }),
      );
      await store.recordStaffMessageMapping({
        ...staffMessage,
        staffMessageId: "staff-message-direct",
        botMessageId: "bot-message-direct",
        createdAtMs: 3_000,
      });
      assert.ok(
        await store.readStaffMessageMapping({
          guildId: GUILD,
          ticketChannelId: "ticket-channel",
          botMessageId: "bot-message-direct",
        }),
      );
      await store.cleanupStaffMessages({ guildId: GUILD, ticketChannelId: "ticket-channel" });
      assert.equal(
        await store.readStaffMessageMapping({
          guildId: GUILD,
          ticketChannelId: "ticket-channel",
          botMessageId: "bot-message",
        }),
        null,
      );
      assert.equal(
        await store.readStaffMessageMappingByStaffMessage({
          guildId: GUILD,
          staffThreadId: "staff-thread",
          staffMessageId: "staff-message",
        }),
        null,
      );

      const reply: TicketTemplateReply = {
        interactionId: "interaction-1",
        guildId: GUILD,
        ticketChannelId: "ticket-channel",
        templateId: "template-1",
        templateInternalName: "Welcome",
        staffUserId: "staff-1",
        botMessageId: null,
        status: "pending",
        createdAtMs: 100,
      };
      const replyClaims = await Promise.all([
        store.claimTicketTemplateReply(reply),
        store.claimTicketTemplateReply(reply),
      ]);
      assert.equal(replyClaims.filter(Boolean).length, 1);
      assert.equal(await store.claimTicketTemplateReply(reply), false);
      await store.completeTicketTemplateReply({
        interactionId: reply.interactionId,
        botMessageId: "bot-reply",
      });
      assert.deepEqual(await store.listTicketTemplateReplies(GUILD, "ticket-channel"), [
        { ...reply, botMessageId: "bot-reply", status: "sent" },
      ]);
      await store.releaseTicketTemplateReply(reply.interactionId);
      assert.equal((await store.listTicketTemplateReplies(GUILD, "ticket-channel")).length, 1);
      const released: TicketTemplateReply = {
        ...reply,
        interactionId: "interaction-2",
        createdAtMs: 200,
      };
      assert.equal(await store.claimTicketTemplateReply(released), true);
      await store.releaseTicketTemplateReply(released.interactionId);
      assert.equal(await store.claimTicketTemplateReply(released), true);
      assert.deepEqual(
        (await store.listTicketTemplateReplies(GUILD, "ticket-channel")).map(
          (entry) => entry.interactionId,
        ),
        ["interaction-2", "interaction-1"],
      );
    });
  },
);

test(
  "native ticket opening enforces per-member limits concurrently and rolls back failed Discord publication",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresTicketStore(database);
      const savedPanel = panel({
        ticketCreationLimit: 1,
        ticketLimitRejectionMessage: "You already have an open ticket.",
        ticketTypes: [
          ticketType(),
          ticketType({ id: "feedback", label: "Feedback", limitExclusion: true }),
        ],
      });
      await store.upsertTicketPanelConfig(savedPanel);
      const deleted: string[] = [];
      let channelSequence = 0;
      let forcedChannelId: string | null = null;
      let failOpeningFor: string | null = null;
      const adapters = {
        async createChannel(): Promise<{ id: string }> {
          if (forcedChannelId) {
            const id = forcedChannelId;
            forcedChannelId = null;
            return { id };
          }
          channelSequence += 1;
          return { id: `channel-${channelSequence}` };
        },
        async deleteChannel(channelId: string): Promise<void> {
          deleted.push(channelId);
        },
        async createOpeningMessage(channelId: string): Promise<{ id: string }> {
          if (channelId === failOpeningFor) throw new Error("Discord unavailable");
          return { id: `opening-${channelId}` };
        },
        async createAutoReplyMessage(): Promise<void> {},
      };
      const options = (
        openerUserId: string,
        type = savedPanel.ticketTypes[0]!,
      ): TicketServiceOptions => ({
        guildId: GUILD,
        openerUserId,
        panel: savedPanel,
        ticketType: type,
        answers: [],
      });
      const serviceStore = {
        ...store,
        readConfig: async () => ({ botUserId: "bot-user", guilds: {} }),
      };

      const first = await openTicket(serviceStore, adapters, options("user-1"));
      assert.equal(first.channelId, "channel-1");
      assert.deepEqual(await store.readOpenTicketByChannel(GUILD, "channel-1"), first);
      await assert.rejects(
        openTicket(serviceStore, adapters, options("user-1")),
        (error: unknown) =>
          error instanceof TicketCreationLimitError &&
          error.rejectionMessage === "You already have an open ticket.",
      );
      assert.equal(
        (
          await store.listClosedTicketInstances({
            guildId: GUILD,
            limit: 10,
            beforeOpenedAtMs: null,
          })
        ).total,
        0,
      );

      const excluded = await openTicket(
        serviceStore,
        adapters,
        options("user-1", savedPanel.ticketTypes[1]!),
      );
      assert.equal(excluded.ticketTypeId, "feedback");
      assert.equal(await store.countOpenTicketsByUser(GUILD, "user-1"), 1);

      const concurrent = await Promise.all(
        Array.from({ length: 6 }, (_, index) =>
          openTicket(serviceStore, adapters, options(`member-${index}`)),
        ),
      );
      assert.equal(new Set(concurrent.map((ticket) => ticket.channelId)).size, 6);
      for (const [index, ticket] of concurrent.entries()) {
        assert.equal(await store.countOpenTicketsByUser(GUILD, `member-${index}`), 1);
        assert.deepEqual(await store.readOpenTicketByChannel(GUILD, ticket.channelId), ticket);
      }

      forcedChannelId = "channel-fail";
      failOpeningFor = "channel-fail";
      await assert.rejects(
        openTicket(serviceStore, adapters, options("user-fail")),
        /Discord unavailable/,
      );
      assert.ok(deleted.includes("channel-fail"));
      assert.equal(await store.readOpenTicketByChannel(GUILD, "channel-fail"), null);

      await database.execute(`
        CREATE FUNCTION haf_test_reject_ticket_insert() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.channel_id = 'channel-insert-fail' THEN
            RAISE EXCEPTION 'injected ticket insert failure';
          END IF;
          RETURN NEW;
        END;
        $$
      `);
      await database.execute(`
        CREATE TRIGGER haf_test_reject_ticket_insert
        BEFORE INSERT ON ticket_instances
        FOR EACH ROW EXECUTE FUNCTION haf_test_reject_ticket_insert()
      `);
      const insertFailingAdapters = {
        ...adapters,
        createChannel: async (): Promise<{ id: string }> => ({ id: "channel-insert-fail" }),
      };
      try {
        await assert.rejects(
          openTicket(serviceStore, insertFailingAdapters, options("user-insert-fail")),
          (error: unknown) =>
            error instanceof TicketPersistenceError &&
            matchesError(/injected ticket insert failure/)(error),
        );
      } finally {
        await database.execute("DROP TRIGGER haf_test_reject_ticket_insert ON ticket_instances");
        await database.execute("DROP FUNCTION haf_test_reject_ticket_insert()");
      }
      assert.ok(deleted.includes("channel-insert-fail"));
      assert.equal(await store.readOpenTicketByChannel(GUILD, "channel-insert-fail"), null);
      assert.equal(await store.countOpenTicketsByUser(GUILD, "user-1"), 1);
    });
  },
);
