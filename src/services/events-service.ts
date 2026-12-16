import {
  eventLifecycleTarget,
  dueEventLifecycleAction,
  eventCanBeEdited,
} from "./event-lifecycle-workflow";
import { buildEventMessage } from "../events";
import { DiscordApiError } from "../discord/client";
import { GuildResourceValidationError } from "../discord/guild-resource-validator";
import { isRecord } from "../unknown-parse";
import type {
  CreateChannelMessageInput,
  DiscordAllowedMentions,
  DiscordMessageResource,
} from "../discord/messages";
import { allowUserMentions, buildAuditEmbed, suppressMentions } from "../discord/messages";
import type {
  AuditEventId,
  EventLifecycleHistoryRecord,
  EventRecord,
  EventReminder,
  EventSignup,
  EventSignupGroup,
  EventTeam,
  EventTeamMembership,
} from "../types";
import { AUDIT_EVENT_LABELS, getGuildEntitlementLimits } from "../types";
import type { EventStore, GuildAuditLogStore, GuildEntitlementStore } from "../runtime/contracts";
import type { EventTeamMutation } from "../runtime/contracts/event-store";
import { resolveAuditChannelId } from "./guild-audit-log-service";
import type {
  GuildResourceScope,
  GuildResourceValidator,
} from "../discord/guild-resource-validator";

export interface EventsDiscordApi {
  createChannelMessage(
    channelId: string,
    body: CreateChannelMessageInput,
  ): Promise<DiscordMessageResource>;
  editChannelMessage(
    channelId: string,
    messageId: string,
    body: CreateChannelMessageInput,
  ): Promise<DiscordMessageResource>;
  createThread(input: {
    channelId: string;
    messageId: string;
    name: string;
  }): Promise<{ id: string }>;
  addThreadMember(threadId: string, userId: string): Promise<void>;
  removeThreadMember(threadId: string, userId: string): Promise<void>;
  addGuildMemberRole(guildId: string, userId: string, roleId: string): Promise<void>;
  removeGuildMemberRole(guildId: string, userId: string, roleId: string): Promise<void>;
}

export interface CreateEventInput {
  guildId: string;
  title: string;
  description: string;
  channelId: string;
  startsAtMs: number;
  endsAtMs: number | null;
  signupCutoffAtMs: number | null;
  signupMode: EventRecord["signupMode"];
  participationMode?: EventRecord["participationMode"];
  requiredTeamSize?: number | null;
  threadEnabled: boolean;
  waitlistedMembersJoinThread: boolean;
  groups: EventSignupGroup[];
  reminders: EventReminder[];
}

export class EventConfigError extends Error {}

export interface EventTeamReadiness {
  teamId: string;
  rosterCount: number;
  confirmedCount: number;
  openPlaces: number;
  ready: boolean;
  reasons: Array<"roster_incomplete" | "member_waitlisted">;
}

export class EventsService {
  constructor(
    private readonly store: EventStore,
    private readonly discord: EventsDiscordApi,
    private readonly auditLogStore?: GuildAuditLogStore,
    private readonly guildEntitlements?: GuildEntitlementStore,
    private readonly guildResources?: GuildResourceValidator,
  ) {}

  async createEvent(input: CreateEventInput): Promise<EventRecord> {
    const now = Date.now();
    const event: EventRecord = {
      guildId: input.guildId,
      id: createEventId(now),
      title: input.title.trim(),
      description: input.description.trim(),
      status: "draft",
      channelId: input.channelId,
      messageId: null,
      threadId: null,
      startsAtMs: input.startsAtMs,
      endsAtMs: input.endsAtMs,
      signupCutoffAtMs: input.signupCutoffAtMs ?? input.startsAtMs,
      signupMode: input.signupMode,
      participationMode: input.participationMode ?? "individual",
      requiredTeamSize: input.requiredTeamSize ?? null,
      threadEnabled: input.threadEnabled,
      waitlistedMembersJoinThread: input.waitlistedMembersJoinThread,
      groups: normalizeGroups(input.groups),
      reminders: normalizeReminders(input.reminders),
      createdAtMs: now,
      updatedAtMs: now,
      publishedAtMs: null,
      cancelledAtMs: null,
      endedAtMs: null,
      archivedAtMs: null,
    };
    validateEvent(event);
    const resources = await this.readGuildResources(event.guildId);
    resources?.requireTextChannel(event.channelId);
    this.requireGroupResources(event.groups, resources);
    await this.store.createEvent(event);
    await this.postAudit("event.create", event);
    return event;
  }

  async publishEvent(input: {
    guildId: string;
    eventId: string;
    actorUserId: string;
  }): Promise<EventRecord> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    if (eventLifecycleTarget(event.status, "publish") === null) {
      throw new EventConfigError("Only draft or scheduled Events can be published.");
    }
    const resources = await this.readGuildResources(event.guildId);
    resources?.requireTextChannel(event.channelId);
    this.requireGroupResources(event.groups, resources);
    if (event.threadId) await resources?.requireThread(event.threadId, event.channelId);

    const signups = await this.store.listSignups(event.guildId, event.id);
    const message = event.messageId
      ? await this.discord.editChannelMessage(
          event.channelId,
          event.messageId,
          buildEventMessage(event, signups),
        )
      : await this.discord.createChannelMessage(event.channelId, buildEventMessage(event, signups));

    let nextEvent: EventRecord = {
      ...event,
      status: "scheduled",
      messageId: message.id,
      publishedAtMs: event.publishedAtMs ?? Date.now(),
      updatedAtMs: Date.now(),
    };

    if (nextEvent.threadEnabled && !nextEvent.threadId) {
      const thread = await this.discord.createThread({
        channelId: nextEvent.channelId,
        messageId: message.id,
        name: nextEvent.title,
      });
      nextEvent = { ...nextEvent, threadId: thread.id, updatedAtMs: Date.now() };
    }

    await this.store.upsertEvent(nextEvent);
    await this.postAudit("event.publish", nextEvent);
    return nextEvent;
  }

  async updateEvent(input: CreateEventInput & { eventId: string }): Promise<EventRecord> {
    const existing = await this.requireEvent(input.guildId, input.eventId);
    if (!eventCanBeEdited(existing.status)) {
      throw new EventConfigError("This Event can no longer be edited.");
    }
    const participationMode = input.participationMode ?? existing.participationMode;
    const requiredTeamSize =
      input.requiredTeamSize === undefined ? existing.requiredTeamSize : input.requiredTeamSize;
    if (
      participationMode !== existing.participationMode ||
      requiredTeamSize !== existing.requiredTeamSize
    ) {
      const [signups, teams] = await Promise.all([
        this.store.listSignups(input.guildId, input.eventId),
        this.store.listEventTeams(input.guildId, input.eventId),
      ]);
      if (signups.length > 0 || teams.length > 0) {
        throw new EventConfigError(
          "Participation mode and Event Team size cannot change after roster activity.",
        );
      }
    }
    const nextEvent: EventRecord = {
      ...existing,
      title: input.title.trim(),
      description: input.description.trim(),
      channelId: input.channelId,
      startsAtMs: input.startsAtMs,
      endsAtMs: input.endsAtMs,
      signupCutoffAtMs: input.signupCutoffAtMs ?? input.startsAtMs,
      signupMode: input.signupMode,
      participationMode,
      requiredTeamSize,
      threadEnabled: input.threadEnabled,
      waitlistedMembersJoinThread: input.waitlistedMembersJoinThread,
      groups: normalizeGroups(input.groups),
      reminders: normalizeReminders(input.reminders),
      updatedAtMs: Date.now(),
    };
    validateEvent(nextEvent);
    const resources = await this.readGuildResources(nextEvent.guildId);
    resources?.requireTextChannel(nextEvent.channelId);
    this.requireGroupResources(nextEvent.groups, resources);
    if (nextEvent.threadId) await resources?.requireThread(nextEvent.threadId, nextEvent.channelId);
    await this.store.upsertEvent(nextEvent);
    await this.refreshEventMessage(nextEvent);
    await this.postAudit("event.update", nextEvent);
    return nextEvent;
  }

  private async commitEventTeamMutation(input: {
    mutation: EventTeamMutation;
    event: EventRecord;
    deleteSignup?: Pick<EventSignup, "guildId" | "eventId" | "userId" | "groupId">;
  }): Promise<void> {
    await this.store.commitEventTeamMutation({
      mutation: input.mutation,
      deleteSignup: input.deleteSignup,
    });
    await this.refreshEventMessage(input.event);
  }

  private async commitEventTeamDisband(input: {
    event: EventRecord;
    team: EventTeam;
    memberships: EventTeamMembership[];
    deleteSignup?: Pick<EventSignup, "guildId" | "eventId" | "userId" | "groupId">;
  }): Promise<void> {
    const leftAtMs = input.team.disbandedAtMs ?? input.team.updatedAtMs;
    await this.store.commitEventTeamDisband({
      team: input.team,
      membershipIds: input.memberships.map((membership) => membership.id),
      leftAtMs,
      deleteSignup: input.deleteSignup,
    });
    await this.refreshEventMessage(input.event);
  }

  async cancelEvent(input: {
    guildId: string;
    eventId: string;
    actorUserId: string;
  }): Promise<EventRecord> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    if (eventLifecycleTarget(event.status, "cancel") === null) {
      throw new EventConfigError("This Event can no longer be cancelled.");
    }
    await this.cleanupConfirmedSideEffects(event);
    return this.updateEventStatus(event, "cancelled", Date.now(), "event.cancel");
  }

  async archiveEvent(input: {
    guildId: string;
    eventId: string;
    actorUserId: string;
  }): Promise<EventRecord> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    if (eventLifecycleTarget(event.status, "archive") === null) {
      throw new EventConfigError("Only ended or cancelled Events can be archived.");
    }
    return this.updateEventStatus(event, "archived", Date.now(), "event.archive");
  }

  async signup(input: {
    guildId: string;
    eventId: string;
    userId: string;
    memberRoleIds: string[];
    groupId: string;
  }): Promise<EventSignup> {
    await this.requirePaidPlan(input.guildId);
    const event = await this.requireMutableEvent(input.guildId, input.eventId);
    const group = requireGroup(event, input.groupId);
    ensureEligible(group, input.memberRoleIds);

    const existing = await this.store.listUserSignups(event.guildId, event.id, input.userId);
    if (event.signupMode === "single_choice") {
      if (
        event.participationMode === "team" &&
        existing.some((signup) => signup.groupId !== input.groupId)
      ) {
        const memberships = await this.store.listActiveEventTeamMemberships(
          event.guildId,
          event.id,
        );
        if (memberships.some((membership) => membership.userId === input.userId)) {
          throw new EventConfigError("Leave your Event Team before changing Signup Groups.");
        }
      }
      for (const signup of existing) {
        if (signup.groupId !== input.groupId) {
          await this.removeSignup(event, signup);
        }
      }
    } else {
      const existingForGroup = existing.find((signup) => signup.groupId === input.groupId);
      if (existingForGroup) {
        return existingForGroup;
      }
    }

    const signups = (await this.store.listSignups(event.guildId, event.id)).filter(
      (signup) => !(signup.userId === input.userId && signup.groupId === input.groupId),
    );
    const status = resolveSignupStatus(group, signups);
    const signup = createSignup(event, input.userId, input.groupId, status);
    await this.store.upsertSignup(signup);
    if (status === "confirmed") {
      await this.applyConfirmedSideEffects(event, group, input.userId);
    }
    await this.refreshEventMessage(event);
    await this.postAudit("event.signup", event, {
      userId: input.userId,
      groupId: group.id,
      status,
    });
    return signup;
  }

  async leaveEvent(input: { guildId: string; eventId: string; userId: string }): Promise<void> {
    await this.requirePaidPlan(input.guildId);
    const event = await this.requireMutableEvent(input.guildId, input.eventId);
    const memberships = await this.store.listActiveEventTeamMemberships(event.guildId, event.id);
    if (memberships.some((membership) => membership.userId === input.userId)) {
      await this.leaveEventTeam(input);
    }
    const signups = await this.store.listUserSignups(event.guildId, event.id, input.userId);
    for (const signup of signups) {
      await this.removeSignup(event, signup);
      await this.promoteNextWaitlisted(event, signup.groupId);
    }
    await this.refreshEventMessage(event);
  }

  async organizerSignup(input: {
    guildId: string;
    eventId: string;
    userId: string;
    groupId: string;
    status?: EventSignup["status"];
  }): Promise<EventSignup> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    if (event.status === "ended" || event.status === "cancelled" || event.status === "archived") {
      throw new EventConfigError("This Event is closed.");
    }
    const group = requireGroup(event, input.groupId);
    const existing = await this.store.listUserSignups(event.guildId, event.id, input.userId);
    if (event.signupMode === "single_choice") {
      for (const signup of existing) {
        if (signup.groupId !== input.groupId) {
          await this.removeSignup(event, signup);
          await this.promoteNextWaitlisted(event, signup.groupId);
        }
      }
    }
    const existingForGroup = existing.find((signup) => signup.groupId === input.groupId);
    const signups = (await this.store.listSignups(event.guildId, event.id)).filter(
      (signup) => !(signup.userId === input.userId && signup.groupId === input.groupId),
    );
    const status = input.status ?? resolveSignupStatus(group, signups);
    const signup: EventSignup = {
      ...(existingForGroup ?? createSignup(event, input.userId, input.groupId, status)),
      status,
      updatedAtMs: Date.now(),
    };
    if (existingForGroup?.status === "confirmed" && status !== "confirmed") {
      await this.removeConfirmedSideEffects(event, existingForGroup);
    }
    await this.store.upsertSignup(signup);
    if (status === "confirmed") {
      await this.applyConfirmedSideEffects(event, group, input.userId);
    }
    await this.refreshEventMessage(event);
    await this.postAudit("event.signup", event, {
      userId: input.userId,
      groupId: input.groupId,
      status,
      source: "admin",
    });
    return signup;
  }

  async listUnassignedParticipants(input: {
    guildId: string;
    eventId: string;
    groupId: string;
  }): Promise<EventSignup[]> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    if (event.participationMode !== "team") {
      throw new EventConfigError("Unassigned participants are available only for team Events.");
    }
    requireGroup(event, input.groupId);
    const [signups, memberships] = await Promise.all([
      this.store.listSignups(input.guildId, input.eventId),
      this.store.listActiveEventTeamMemberships(input.guildId, input.eventId),
    ]);
    const assignedUserIds = new Set(memberships.map((membership) => membership.userId));
    return signups.filter(
      (signup) => signup.groupId === input.groupId && !assignedUserIds.has(signup.userId),
    );
  }

  async createEventTeam(input: {
    guildId: string;
    eventId: string;
    userId: string;
    groupId: string;
    name: string;
    actorUserId?: string;
  }): Promise<EventTeam> {
    await this.requirePaidPlan(input.guildId);
    const event = await this.requireMutableEvent(input.guildId, input.eventId);
    if (event.participationMode !== "team") {
      throw new EventConfigError("Event Teams are available only for team Events.");
    }
    requireGroup(event, input.groupId);
    const signup = (
      await this.store.listUserSignups(input.guildId, input.eventId, input.userId)
    ).find((candidate) => candidate.groupId === input.groupId);
    if (!signup) {
      throw new EventConfigError("Join this Signup Group before creating an Event Team.");
    }
    const existingMemberships = await this.store.listActiveEventTeamMemberships(
      input.guildId,
      input.eventId,
    );
    if (existingMemberships.some((membership) => membership.userId === input.userId)) {
      throw new EventConfigError("You already belong to an Event Team.");
    }
    const { name, normalizedName } = normalizeEventTeamName(input.name);
    const existingTeams = await this.store.listEventTeams(input.guildId, input.eventId);
    if (existingTeams.some((team) => team.normalizedName === normalizedName)) {
      throw new EventConfigError("An Event Team with that name already exists.");
    }
    const actorUserId = input.actorUserId ?? input.userId;
    const now = Date.now();
    const team: EventTeam = {
      guildId: input.guildId,
      eventId: input.eventId,
      id: createEventTeamId(now),
      groupId: input.groupId,
      name,
      normalizedName,
      captainUserId: input.userId,
      status: "active",
      createdByUserId: actorUserId,
      createdAtMs: now,
      updatedAtMs: now,
      disbandedAtMs: null,
    };
    const membership: EventTeamMembership = {
      guildId: input.guildId,
      eventId: input.eventId,
      id: createEventTeamMembershipId(now),
      teamId: team.id,
      groupId: input.groupId,
      userId: input.userId,
      joinedAtMs: now,
      leftAtMs: null,
    };
    await this.commitEventTeamMutation({
      mutation: { kind: "create_team", team, membership },
      event,
    });
    return team;
  }

  async getEventTeamReadiness(input: {
    guildId: string;
    eventId: string;
    teamId: string;
  }): Promise<EventTeamReadiness> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    if (event.participationMode !== "team" || event.requiredTeamSize === null) {
      throw new EventConfigError("Event Team readiness is available only for team Events.");
    }
    const [teams, memberships, signups] = await Promise.all([
      this.store.listEventTeams(input.guildId, input.eventId),
      this.store.listActiveEventTeamMemberships(input.guildId, input.eventId),
      this.store.listSignups(input.guildId, input.eventId),
    ]);
    const team = teams.find((candidate) => candidate.id === input.teamId);
    if (!team) throw new EventConfigError("Event Team not found.");
    const roster = memberships.filter((membership) => membership.teamId === team.id);
    const confirmedUserIds = new Set(
      signups
        .filter((signup) => signup.groupId === team.groupId && signup.status === "confirmed")
        .map((signup) => signup.userId),
    );
    const confirmedCount = roster.filter((membership) =>
      confirmedUserIds.has(membership.userId),
    ).length;
    const reasons: EventTeamReadiness["reasons"] = [];
    if (roster.length !== event.requiredTeamSize) reasons.push("roster_incomplete");
    if (confirmedCount !== roster.length) reasons.push("member_waitlisted");
    return {
      teamId: team.id,
      rosterCount: roster.length,
      confirmedCount,
      openPlaces: Math.max(0, event.requiredTeamSize - roster.length),
      ready: team.status === "active" && reasons.length === 0,
      reasons,
    };
  }

  /** Returns Team metadata for private management views; member identities are not included. */
  async listEventTeams(input: { guildId: string; eventId: string }): Promise<EventTeam[]> {
    await this.requireEvent(input.guildId, input.eventId);
    return this.store.listEventTeams(input.guildId, input.eventId);
  }

  async getEventTeamManagementView(input: { guildId: string; eventId: string; userId: string }) {
    const event = await this.requireEvent(input.guildId, input.eventId);
    const [teams, memberships, allSignups] = await Promise.all([
      this.store.listEventTeams(input.guildId, input.eventId),
      this.store.listActiveEventTeamMemberships(input.guildId, input.eventId),
      this.store.listSignups(input.guildId, input.eventId),
    ]);
    const publicTeams = await Promise.all(
      teams
        .filter((team) => team.status === "active")
        .map(async (team) => {
          const roster = memberships.filter((membership) => membership.teamId === team.id);
          const readiness =
            event.participationMode === "team" && event.requiredTeamSize !== null
              ? await this.getEventTeamReadiness({
                  guildId: input.guildId,
                  eventId: input.eventId,
                  teamId: team.id,
                })
              : null;
          return {
            id: team.id,
            name: team.name,
            groupId: team.groupId,
            captainUserId: team.captainUserId,
            status: team.status,
            rosterCount: roster.length,
            readiness,
            openPlaces: readiness?.openPlaces ?? null,
          };
        }),
    );
    const ownMembership =
      memberships.find((membership) => membership.userId === input.userId) ?? null;
    const captainGroups = new Set(
      teams
        .filter((team) => team.status === "active" && team.captainUserId === input.userId)
        .map((team) => team.groupId),
    );
    const assignedUserIds = new Set(memberships.map((membership) => membership.userId));
    return {
      eventId: event.id,
      userId: input.userId,
      signups: allSignups.filter((signup) => signup.userId === input.userId),
      membership: ownMembership,
      eligibleUnassignedParticipants: allSignups
        .filter(
          (signup) => captainGroups.has(signup.groupId) && !assignedUserIds.has(signup.userId),
        )
        .map((signup) => ({
          userId: signup.userId,
          groupId: signup.groupId,
          status: signup.status,
        })),
      teams: publicTeams,
    };
  }

  async getEventTeamRoster(input: {
    guildId: string;
    eventId: string;
    teamId: string;
  }): Promise<string[]> {
    await this.requireEvent(input.guildId, input.eventId);
    const team = await this.requireActiveTeam(input.guildId, input.eventId, input.teamId);
    const memberships = await this.store.listActiveEventTeamMemberships(
      input.guildId,
      input.eventId,
    );
    return memberships
      .filter((membership) => membership.teamId === team.id)
      .map((membership) => membership.userId);
  }

  /** Canonical-message aggregate with counts only, never an unassigned user list. */
  async getEventTeamMessageAggregate(input: { guildId: string; eventId: string }): Promise<{
    teamCount: number;
    readyTeamCount: number;
    incompleteTeamCount: number;
    unassignedCount: number;
    assignedCount: number;
    capacity: number;
  }> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    const [teams, memberships, signups] = await Promise.all([
      this.store.listEventTeams(input.guildId, input.eventId),
      this.store.listActiveEventTeamMemberships(input.guildId, input.eventId),
      this.store.listSignups(input.guildId, input.eventId),
    ]);
    if (event.participationMode !== "team" || event.requiredTeamSize === null) {
      return {
        teamCount: 0,
        readyTeamCount: 0,
        incompleteTeamCount: 0,
        unassignedCount: 0,
        assignedCount: 0,
        capacity: 0,
      };
    }
    const assignedIds = new Set(memberships.map((membership) => membership.userId));
    const eligibleSignups = signups.filter((signup) => signup.status === "confirmed");
    const readyTeamIds = new Set<string>();
    for (const team of teams) {
      const roster = memberships.filter((membership) => membership.teamId === team.id);
      const confirmedCount = roster.filter((membership) =>
        eligibleSignups.some(
          (signup) => signup.userId === membership.userId && signup.groupId === team.groupId,
        ),
      ).length;
      if (
        team.status === "active" &&
        roster.length === event.requiredTeamSize &&
        confirmedCount === roster.length
      ) {
        readyTeamIds.add(team.id);
      }
    }
    return {
      teamCount: teams.filter((team) => team.status === "active").length,
      readyTeamCount: readyTeamIds.size,
      incompleteTeamCount: teams.filter(
        (team) => team.status === "active" && !readyTeamIds.has(team.id),
      ).length,
      unassignedCount: eligibleSignups.filter((signup) => !assignedIds.has(signup.userId)).length,
      assignedCount: assignedIds.size,
      capacity: teams.filter((team) => team.status === "active").length * event.requiredTeamSize,
    };
  }

  async organizerAddEventTeamMember(input: {
    guildId: string;
    eventId: string;
    teamId: string;
    userId: string;
    actorUserId?: string;
  }): Promise<EventTeamMembership> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    if (
      event.participationMode !== "team" ||
      event.requiredTeamSize === null ||
      event.status === "ended" ||
      event.status === "cancelled" ||
      event.status === "archived"
    ) {
      throw new EventConfigError("This Event Team roster can no longer be changed.");
    }
    const [teams, memberships, signups] = await Promise.all([
      this.store.listEventTeams(input.guildId, input.eventId),
      this.store.listActiveEventTeamMemberships(input.guildId, input.eventId),
      this.store.listUserSignups(input.guildId, input.eventId, input.userId),
    ]);
    const team = teams.find(
      (candidate) => candidate.id === input.teamId && candidate.status === "active",
    );
    if (!team) throw new EventConfigError("Event Team not found.");
    if (!signups.some((signup) => signup.groupId === team.groupId)) {
      throw new EventConfigError("The participant must join the Event Team's Signup Group first.");
    }
    if (memberships.some((membership) => membership.userId === input.userId)) {
      throw new EventConfigError("The participant already belongs to an Event Team.");
    }
    if (
      memberships.filter((membership) => membership.teamId === input.teamId).length >=
      event.requiredTeamSize
    ) {
      throw new EventConfigError("This Event Team roster is full.");
    }
    const now = Date.now();
    const membership: EventTeamMembership = {
      guildId: input.guildId,
      eventId: input.eventId,
      id: createEventTeamMembershipId(now),
      teamId: team.id,
      groupId: team.groupId,
      userId: input.userId,
      joinedAtMs: now,
      leftAtMs: null,
    };
    await this.commitEventTeamMutation({
      mutation: { kind: "add_membership", membership },
      event,
    });
    return membership;
  }

  async organizerOverrideEventTeam(input: {
    guildId: string;
    eventId: string;
    teamId: string;
    actorUserId: string;
    confirmed: boolean;
    action: "rename" | "disband" | "transfer_captain" | "remove_member";
    name?: string;
    userId?: string;
    newCaptainUserId?: string;
  }): Promise<{ team: EventTeam; membership?: EventTeamMembership }> {
    await this.requirePaidPlan(input.guildId);
    if (!input.confirmed) {
      throw new EventConfigError("Confirm this Event Team administrator override.");
    }
    const event = await this.requireEvent(input.guildId, input.eventId);
    if (
      event.participationMode !== "team" ||
      event.status === "ended" ||
      event.status === "cancelled" ||
      event.status === "archived"
    ) {
      throw new EventConfigError("This Event Team roster can no longer be changed.");
    }
    const team = await this.requireActiveTeam(input.guildId, input.eventId, input.teamId);
    const memberships = (
      await this.store.listActiveEventTeamMemberships(input.guildId, input.eventId)
    ).filter((membership) => membership.teamId === team.id);
    const now = Date.now();

    if (input.action === "rename") {
      if (!input.name) throw new EventConfigError("Enter a new Event Team name.");
      const { name, normalizedName } = normalizeEventTeamName(input.name);
      const duplicate = (await this.store.listEventTeams(input.guildId, input.eventId)).some(
        (candidate) =>
          candidate.id !== team.id &&
          candidate.status === "active" &&
          candidate.normalizedName === normalizedName,
      );
      if (duplicate) throw new EventConfigError("An Event Team with that name already exists.");
      const updated = { ...team, name, normalizedName, updatedAtMs: now };
      await this.commitEventTeamMutation({
        mutation: { kind: "update_team", team: updated },
        event,
      });
      return { team: updated };
    }

    if (input.action === "transfer_captain") {
      if (
        !input.newCaptainUserId ||
        !memberships.some((membership) => membership.userId === input.newCaptainUserId)
      ) {
        throw new EventConfigError("Choose an active Event Team member as captain.");
      }
      const updated = { ...team, captainUserId: input.newCaptainUserId, updatedAtMs: now };
      await this.commitEventTeamMutation({
        mutation: { kind: "update_team", team: updated },
        event,
      });
      return { team: updated };
    }

    if (input.action === "remove_member") {
      if (!input.userId) throw new EventConfigError("Choose an Event Team member to remove.");
      const membership = memberships.find((candidate) => candidate.userId === input.userId);
      if (!membership) throw new EventConfigError("That participant is not on this Event Team.");
      const remaining = memberships
        .filter((candidate) => candidate.id !== membership.id)
        .sort(
          (left, right) =>
            left.joinedAtMs - right.joinedAtMs || left.userId.localeCompare(right.userId),
        );
      const updated: EventTeam = {
        ...team,
        captainUserId:
          team.captainUserId === input.userId && remaining[0]
            ? remaining[0].userId
            : team.captainUserId,
        status: remaining.length === 0 ? "disbanded" : "active",
        updatedAtMs: now,
        disbandedAtMs: remaining.length === 0 ? now : null,
      };
      const removed = { ...membership, leftAtMs: now };
      if (remaining.length === 0) {
        await this.commitEventTeamDisband({
          event,
          team: updated,
          memberships: [membership],
        });
      } else {
        await this.commitEventTeamMutation({
          event,
          mutation: {
            kind: "leave_membership",
            team: updated,
            membershipId: membership.id,
            leftAtMs: now,
          },
        });
      }
      return { team: updated, membership: removed };
    }

    const updated: EventTeam = {
      ...team,
      status: "disbanded",
      updatedAtMs: now,
      disbandedAtMs: now,
    };
    await this.commitEventTeamDisband({
      event,
      team: updated,
      memberships,
    });
    return { team: updated };
  }

  async leaveEventTeam(input: {
    guildId: string;
    eventId: string;
    userId: string;
  }): Promise<EventTeam> {
    await this.requirePaidPlan(input.guildId);
    const event = await this.requireMutableEvent(input.guildId, input.eventId);
    const [teams, memberships] = await Promise.all([
      this.store.listEventTeams(input.guildId, input.eventId),
      this.store.listActiveEventTeamMemberships(input.guildId, input.eventId),
    ]);
    const membership = memberships.find((candidate) => candidate.userId === input.userId);
    if (!membership) throw new EventConfigError("You do not belong to an Event Team.");
    const team = teams.find(
      (candidate) => candidate.id === membership.teamId && candidate.status === "active",
    );
    if (!team) throw new EventConfigError("Event Team not found.");
    const remaining = memberships
      .filter((candidate) => candidate.teamId === team.id && candidate.id !== membership.id)
      .sort((left, right) => left.joinedAtMs - right.joinedAtMs);
    const now = Date.now();
    const updated: EventTeam = {
      ...team,
      captainUserId:
        remaining.length > 0 && team.captainUserId === input.userId
          ? remaining[0]!.userId
          : team.captainUserId,
      status: remaining.length === 0 ? "disbanded" : team.status,
      updatedAtMs: now,
      disbandedAtMs: remaining.length === 0 ? now : team.disbandedAtMs,
    };
    if (remaining.length === 0) {
      await this.commitEventTeamDisband({
        event,
        team: updated,
        memberships: [membership],
      });
    } else {
      await this.commitEventTeamMutation({
        event,
        mutation: {
          kind: "leave_membership",
          team: updated,
          membershipId: membership.id,
          leftAtMs: now,
        },
      });
    }
    return updated;
  }

  async organizerRemoveSignup(input: {
    guildId: string;
    eventId: string;
    userId: string;
    groupId: string;
  }): Promise<void> {
    const event = await this.requireEvent(input.guildId, input.eventId);
    const signup = (await this.store.listUserSignups(event.guildId, event.id, input.userId)).find(
      (item) => item.groupId === input.groupId,
    );
    if (!signup) return;
    const memberships = await this.store.listActiveEventTeamMemberships(event.guildId, event.id);
    const membership = memberships.find(
      (item) => item.userId === input.userId && item.groupId === input.groupId,
    );
    if (membership) {
      const team = (await this.store.listEventTeams(event.guildId, event.id)).find(
        (item) => item.id === membership.teamId && item.status === "active",
      );
      if (!team) throw new EventConfigError("Event Team not found.");
      if (["ended", "cancelled", "archived"].includes(event.status)) {
        throw new EventConfigError("This Event Team roster can no longer be changed.");
      }
      const now = Date.now();
      const remaining = memberships
        .filter((item) => item.teamId === team.id && item.id !== membership.id)
        .sort(
          (left, right) =>
            left.joinedAtMs - right.joinedAtMs || left.userId.localeCompare(right.userId),
        );
      const updated: EventTeam = {
        ...team,
        captainUserId:
          team.captainUserId === input.userId && remaining[0]
            ? remaining[0].userId
            : team.captainUserId,
        status: remaining.length === 0 ? "disbanded" : "active",
        updatedAtMs: now,
        disbandedAtMs: remaining.length === 0 ? now : null,
      };
      const deleteSignup = {
        guildId: signup.guildId,
        eventId: signup.eventId,
        userId: signup.userId,
        groupId: signup.groupId,
      };
      if (remaining.length === 0) {
        await this.commitEventTeamDisband({
          event,
          team: updated,
          memberships: [membership],
          deleteSignup,
        });
      } else {
        await this.commitEventTeamMutation({
          event,
          mutation: {
            kind: "leave_membership",
            team: updated,
            membershipId: membership.id,
            leftAtMs: now,
          },
          deleteSignup,
        });
      }
      if (signup.status === "confirmed") await this.removeConfirmedSideEffects(event, signup);
    } else {
      await this.removeSignup(event, signup);
    }
    await this.promoteNextWaitlisted(event, input.groupId);
    await this.refreshEventMessage(event);
    await this.postAudit("event.leave", event, {
      userId: input.userId,
      groupId: input.groupId,
      source: "admin",
    });
  }

  async leaveGroup(event: EventRecord, userId: string, groupId: string): Promise<void> {
    const signups = await this.store.listUserSignups(event.guildId, event.id, userId);
    const signup = signups.find((item) => item.groupId === groupId);
    if (!signup) return;
    await this.removeSignup(event, signup);
    await this.promoteNextWaitlisted(event, groupId);
    await this.refreshEventMessage(event);
  }

  async processDueReminders(nowMs = Date.now()): Promise<number> {
    const dueReminders = await this.store.listDueReminders(nowMs, 50);
    let sent = 0;
    for (const { event, reminder } of dueReminders) {
      const entitlement = await this.readEntitlement(event.guildId);
      if (entitlement && !getGuildEntitlementLimits(entitlement.tier).paidFeatures) continue;
      if (entitlement && reminderDueAtMs(event, reminder) < entitlement.updatedAtMs) {
        await this.store.updateReminderSentAt({
          guildId: event.guildId,
          eventId: event.id,
          reminderId: reminder.id,
          sentAtMs: nowMs,
        });
        continue;
      }
      const signups = await this.store.listSignups(event.guildId, event.id);
      const audience = resolveReminderAudience(reminder, signups);
      const destinationChannelId = event.threadId ?? event.channelId;
      const resources = await this.readGuildResources(event.guildId);
      if (event.threadId) await resources?.requireThread(event.threadId, event.channelId);
      else resources?.requireTextChannel(event.channelId);
      await this.discord.createChannelMessage(destinationChannelId, {
        content: buildReminderContent(event, reminder, audience.userIds),
        allowed_mentions: audience.allowedMentions,
      });
      await this.store.updateReminderSentAt({
        guildId: event.guildId,
        eventId: event.id,
        reminderId: reminder.id,
        sentAtMs: nowMs,
      });
      await this.postAudit("event.reminder", event, {
        reminderId: reminder.id,
        audience: reminder.audience,
      });
      sent += 1;
    }
    return sent;
  }

  async processDueLifecycle(nowMs = Date.now()): Promise<number> {
    const dueEvents = await this.store.listDueLifecycleEvents(nowMs, 50);
    let changed = 0;
    for (const event of dueEvents) {
      if (!(await this.isPaidPlan(event.guildId))) continue;
      const action = dueEventLifecycleAction(event, nowMs);
      if (action === "end") {
        await this.endEvent(event, nowMs);
        changed += 1;
      } else if (action === "start") {
        await this.updateEventStatus(event, "live", nowMs, "event.lifecycle");
        changed += 1;
      }
    }
    return changed;
  }

  private async readEntitlement(guildId: string) {
    return this.guildEntitlements?.readGuildEntitlement(guildId);
  }

  private async requireActiveTeam(
    guildId: string,
    eventId: string,
    teamId: string,
  ): Promise<EventTeam> {
    const team = (await this.store.listEventTeams(guildId, eventId)).find(
      (item) => item.id === teamId && item.status === "active",
    );
    if (!team) throw new EventConfigError("Event Team not found.");
    return team;
  }

  private async isPaidPlan(guildId: string): Promise<boolean> {
    const entitlement = await this.readEntitlement(guildId);
    return !entitlement || getGuildEntitlementLimits(entitlement.tier).paidFeatures;
  }

  private async requirePaidPlan(guildId: string): Promise<void> {
    if (!(await this.isPaidPlan(guildId))) {
      throw new EventConfigError("Events requires a paid plan.");
    }
  }

  private async endEvent(event: EventRecord, nowMs: number): Promise<void> {
    await this.cleanupConfirmedSideEffects(event);
    await this.updateEventStatus(event, "ended", nowMs, "event.lifecycle");
  }

  private async cleanupConfirmedSideEffects(event: EventRecord): Promise<void> {
    const signups = await this.store.listSignups(event.guildId, event.id);
    for (const signup of signups) {
      if (signup.status !== "confirmed") continue;
      await this.removeConfirmedSideEffects(event, signup).catch(() => undefined);
    }
  }

  private async updateEventStatus(
    event: EventRecord,
    status: EventRecord["status"],
    nowMs: number,
    auditEventId?: AuditEventId,
  ): Promise<EventRecord> {
    const nextEvent: EventRecord = {
      ...event,
      status,
      updatedAtMs: nowMs,
      endedAtMs: status === "ended" ? nowMs : event.endedAtMs,
      cancelledAtMs: status === "cancelled" ? nowMs : event.cancelledAtMs,
      archivedAtMs: status === "archived" ? nowMs : event.archivedAtMs,
    };
    const history: EventLifecycleHistoryRecord = {
      guildId: event.guildId,
      eventId: event.id,
      id: `event-history-${nowMs}-${Math.random().toString(36).slice(2, 8)}`,
      fromStatus: event.status,
      toStatus: status,
      occurredAtMs: nowMs,
      retentionExpiresAtMs: nowMs + 365 * 24 * 60 * 60 * 1000,
    };
    await this.store.commitEventLifecycleTransition({
      event: nextEvent,
      history,
      expectedStatus: event.status,
    });
    await this.refreshEventMessage(nextEvent);
    if (auditEventId) {
      await this.postAudit(auditEventId, nextEvent, { status });
    }
    return nextEvent;
  }

  private async removeSignup(event: EventRecord, signup: EventSignup): Promise<void> {
    if (signup.status === "confirmed") {
      await this.removeConfirmedSideEffects(event, signup);
    }
    await this.store.deleteSignup({
      guildId: signup.guildId,
      eventId: signup.eventId,
      userId: signup.userId,
      groupId: signup.groupId,
    });
    await this.postAudit("event.leave", event, {
      userId: signup.userId,
      groupId: signup.groupId,
      status: signup.status,
    });
  }

  private async promoteNextWaitlisted(event: EventRecord, groupId: string): Promise<void> {
    const group = requireGroup(event, groupId);
    const signups = await this.store.listSignups(event.guildId, event.id);
    if (resolveSignupStatus(group, signups) !== "confirmed") return;
    const next = signups.find(
      (signup) => signup.groupId === groupId && signup.status === "waitlisted",
    );
    if (!next) return;
    const promoted: EventSignup = { ...next, status: "confirmed", updatedAtMs: Date.now() };
    await this.store.upsertSignup(promoted);
    await this.applyConfirmedSideEffects(event, group, promoted.userId);
    await this.postAudit("event.signup", event, {
      userId: promoted.userId,
      groupId,
      status: "confirmed",
      source: "waitlist-promotion",
    });
  }

  private async removeConfirmedSideEffects(event: EventRecord, signup: EventSignup): Promise<void> {
    const group = event.groups.find((item) => item.id === signup.groupId);
    const resources = await this.readGuildResources(event.guildId);
    if (group?.grantRoleId) {
      try {
        resources?.requireRole(group.grantRoleId);
        await this.discord.removeGuildMemberRole(event.guildId, signup.userId, group.grantRoleId);
      } catch (error) {
        // Departed/deleted accounts already have no access to this Guild.
        if (isAbsentDiscordResource(error, [10007, 10013])) return;
        const missingRole =
          error instanceof GuildResourceValidationError && error.resourceKind === "role";
        if (!missingRole && !isAbsentDiscordResource(error, [10011])) throw error;
      }
    }
    await this.removeEventThreadAccess(event, signup.userId, resources);
  }

  private async removeEventThreadAccess(
    event: EventRecord,
    userId: string,
    resources: GuildResourceScope | null,
  ): Promise<void> {
    if (!event.threadId) return;
    try {
      await resources?.requireThread(event.threadId, event.channelId);
    } catch (error) {
      if (isAbsentDiscordResource(error, [10003])) return;
      throw error;
    }
    try {
      await this.discord.removeThreadMember(event.threadId, userId);
    } catch (error) {
      if (!isAbsentDiscordResource(error, [10003, 10007, 10013])) throw error;
    }
  }

  private async applyConfirmedSideEffects(
    event: EventRecord,
    group: EventSignupGroup,
    userId: string,
  ): Promise<void> {
    const resources = await this.readGuildResources(event.guildId);
    if (group.grantRoleId) resources?.requireRole(group.grantRoleId);
    if (event.threadId) await resources?.requireThread(event.threadId, event.channelId);
    if (group.grantRoleId) {
      await this.discord.addGuildMemberRole(event.guildId, userId, group.grantRoleId);
    }
    if (event.threadId) {
      await this.discord.addThreadMember(event.threadId, userId).catch(() => undefined);
    }
  }

  private async refreshEventMessage(event: EventRecord): Promise<void> {
    if (!event.messageId) return;
    const latest = (await this.store.readEvent(event.guildId, event.id)) ?? event;
    const signups = await this.store.listSignups(event.guildId, event.id);
    (await this.readGuildResources(latest.guildId))?.requireTextChannel(latest.channelId);
    const teamAggregate =
      latest.participationMode === "team"
        ? await this.getEventTeamMessageAggregate({ guildId: latest.guildId, eventId: latest.id })
        : undefined;
    await this.discord.editChannelMessage(
      latest.channelId,
      latest.messageId ?? event.messageId,
      buildEventMessage(latest, signups, teamAggregate),
    );
  }

  private async readGuildResources(guildId: string): Promise<GuildResourceScope | null> {
    return this.guildResources ? await this.guildResources.forGuild(guildId) : null;
  }

  private requireGroupResources(
    groups: EventSignupGroup[],
    resources: GuildResourceScope | null,
  ): void {
    if (!resources) return;
    for (const group of groups) {
      resources.requireRoles(group.allowedRoleIds);
      resources.requireRoles(group.blockedRoleIds);
      if (group.grantRoleId) resources.requireRole(group.grantRoleId);
    }
  }

  private async requireEvent(guildId: string, eventId: string): Promise<EventRecord> {
    const event = await this.store.readEvent(guildId, eventId);
    if (!event) throw new EventConfigError("Event not found.");
    return event;
  }

  private async requireMutableEvent(guildId: string, eventId: string): Promise<EventRecord> {
    const event = await this.requireEvent(guildId, eventId);
    if (event.status !== "scheduled" && event.status !== "live") {
      throw new EventConfigError("This Event is not open for signup.");
    }
    if (Date.now() >= event.signupCutoffAtMs) {
      throw new EventConfigError("Signups are closed for this Event.");
    }
    return event;
  }

  private async postAudit(
    eventId: AuditEventId,
    event: EventRecord,
    context: Record<string, unknown> = {},
  ): Promise<void> {
    if (!this.auditLogStore) return;
    const channelId = await resolveAuditChannelId(event.guildId, null, this.auditLogStore, eventId);
    if (!channelId) return;
    try {
      (await this.readGuildResources(event.guildId))?.requireTextChannel(channelId);
      await this.discord.createChannelMessage(channelId, {
        embeds: [
          buildAuditEmbed({
            title: AUDIT_EVENT_LABELS[eventId] ?? eventId,
            color:
              eventId === "event.cancel"
                ? 0xed4245
                : eventId === "event.signup"
                  ? 0x57f287
                  : 0x5865f2,
            fields: [
              { name: "Event", value: event.title || event.id },
              { name: "Event ID", value: event.id },
              { name: "Status", value: event.status },
              { name: "Channel", value: `<#${event.channelId}>` },
              ...Object.entries(context).map(([key, value]) => ({
                name: key,
                value: String(value),
              })),
            ],
          }),
        ],
        allowed_mentions: suppressMentions(),
      });
    } catch (error) {
      console.error("Failed to post Event audit message", error);
    }
  }
}

function isAbsentDiscordResource(error: unknown, codes: readonly number[]): boolean {
  const cause = error instanceof GuildResourceValidationError ? error.cause : error;
  if (!(cause instanceof DiscordApiError) || cause.status !== 404) return false;
  try {
    const details: unknown = JSON.parse(cause.details);
    return isRecord(details) && typeof details.code === "number" && codes.includes(details.code);
  } catch {
    return false;
  }
}

function reminderDueAtMs(event: EventRecord, reminder: EventReminder): number {
  return event.startsAtMs - reminder.offsetMinutes * 60_000;
}

function createEventId(nowMs: number): string {
  return `event-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEventTeamId(nowMs: number): string {
  return `event-team-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEventTeamMembershipId(nowMs: number): string {
  return `event-team-member-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeEventTeamName(value: string): { name: string; normalizedName: string } {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 40) {
    throw new EventConfigError("Event Team names must be between 2 and 40 characters.");
  }
  if (/[@\r\n]/u.test(name)) {
    throw new EventConfigError("Event Team names cannot contain mentions or line breaks.");
  }
  const normalizedName = name.toLocaleLowerCase("en-US");
  return { name, normalizedName };
}

function createSignup(
  event: EventRecord,
  userId: string,
  groupId: string,
  status: EventSignup["status"],
): EventSignup {
  const now = Date.now();
  return {
    guildId: event.guildId,
    eventId: event.id,
    userId,
    groupId,
    status,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

function resolveSignupStatus(
  group: EventSignupGroup,
  signups: EventSignup[],
): EventSignup["status"] {
  if (group.capacity === null) return "confirmed";
  const confirmed = signups.filter(
    (signup) => signup.groupId === group.id && signup.status === "confirmed",
  ).length;
  if (confirmed < group.capacity) return "confirmed";
  if (group.waitlistEnabled) return "waitlisted";
  throw new EventConfigError(`${group.label} is full.`);
}

function requireGroup(event: EventRecord, groupId: string): EventSignupGroup {
  const group = event.groups.find((item) => item.id === groupId);
  if (!group) throw new EventConfigError("Signup group not found.");
  return group;
}

function ensureEligible(group: EventSignupGroup, memberRoleIds: string[]): void {
  if (
    group.allowedRoleIds.length > 0 &&
    !group.allowedRoleIds.some((roleId) => memberRoleIds.includes(roleId))
  ) {
    throw new EventConfigError("You do not have the required role for this Signup Group.");
  }
  if (group.blockedRoleIds.some((roleId) => memberRoleIds.includes(roleId))) {
    throw new EventConfigError("You cannot join this Signup Group with your current roles.");
  }
}

function validateEvent(event: EventRecord): void {
  if (!event.title) throw new EventConfigError("Event title is required.");
  if (!event.channelId) throw new EventConfigError("Event channel is required.");
  if (!Number.isFinite(event.startsAtMs))
    throw new EventConfigError("Event start time is required.");
  if (event.groups.length === 0) throw new EventConfigError("Add at least one Signup Group.");
  if (
    event.participationMode === "team" &&
    (!Number.isInteger(event.requiredTeamSize) ||
      event.requiredTeamSize === null ||
      event.requiredTeamSize < 2 ||
      event.requiredTeamSize > 50)
  ) {
    throw new EventConfigError("Event Team size must be between 2 and 50.");
  }
  if (event.participationMode === "team" && event.signupMode !== "single_choice") {
    throw new EventConfigError("Team Events require single-choice Signup Groups.");
  }
}

function normalizeGroups(groups: EventSignupGroup[]): EventSignupGroup[] {
  return groups.map((group) => ({
    ...group,
    id: group.id.trim(),
    label: group.label.trim(),
    emoji: normalizeOptionalString(group.emoji),
    capacity: group.capacity === null ? null : Math.max(1, Math.floor(group.capacity)),
    allowedRoleIds: uniqueStrings(group.allowedRoleIds),
    blockedRoleIds: uniqueStrings(group.blockedRoleIds),
    grantRoleId: normalizeOptionalString(group.grantRoleId),
  }));
}

function normalizeReminders(reminders: EventReminder[]): EventReminder[] {
  return reminders.map((reminder) => ({
    ...reminder,
    id: reminder.id.trim(),
    signupGroupIds: uniqueStrings(reminder.signupGroupIds),
    message: reminder.message.trim(),
  }));
}

function normalizeOptionalString(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function resolveReminderAudience(
  reminder: EventReminder,
  signups: EventSignup[],
): { userIds: string[]; allowedMentions: DiscordAllowedMentions } {
  if (reminder.audience === "channel_public" || reminder.audience === "not_signed_up") {
    return { userIds: [], allowedMentions: suppressMentions() };
  }
  const matching = signups.filter((signup) => {
    if (reminder.audience === "signed_up") return signup.status === "confirmed";
    if (reminder.audience === "waitlisted") return signup.status === "waitlisted";
    if (reminder.audience === "signup_group") {
      return signup.status === "confirmed" && reminder.signupGroupIds.includes(signup.groupId);
    }
    return false;
  });
  const userIds = [...new Set(matching.map((signup) => signup.userId))];
  return {
    userIds,
    allowedMentions: userIds.length > 0 ? allowUserMentions(userIds) : suppressMentions(),
  };
}

function buildReminderContent(
  event: EventRecord,
  reminder: EventReminder,
  userIds: string[],
): string {
  return [
    userIds.map((userId) => `<@${userId}>`).join(" "),
    `**${event.title}**`,
    reminder.message || `Event starts <t:${Math.floor(event.startsAtMs / 1000)}:R>.`,
  ]
    .filter(Boolean)
    .join("\n");
}
