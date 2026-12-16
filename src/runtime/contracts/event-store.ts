import type {
  EventRecord,
  EventReminder,
  EventSignup,
  EventTeam,
  EventTeamMembership,
  EventLifecycleHistoryRecord,
} from "../../types";

export interface EventReminderDue {
  event: EventRecord;
  reminder: EventReminder;
}

/** One manual Event Team mutation, committed atomically by the store. */
export type EventTeamMutation =
  | { kind: "create_team"; team: EventTeam; membership: EventTeamMembership }
  | { kind: "add_membership"; membership: EventTeamMembership }
  | { kind: "leave_membership"; team: EventTeam; membershipId: string; leftAtMs: number }
  | { kind: "update_team"; team: EventTeam };

export interface EventTeamMutationCommitInput {
  mutation: EventTeamMutation;
  deleteSignup?: Pick<EventSignup, "guildId" | "eventId" | "userId" | "groupId">;
}

export interface EventTeamDisbandCommitInput {
  team: EventTeam;
  membershipIds: string[];
  leftAtMs: number;
  deleteSignup?: Pick<EventSignup, "guildId" | "eventId" | "userId" | "groupId">;
}

export interface EventLifecycleTransitionCommitInput {
  event: EventRecord;
  history: EventLifecycleHistoryRecord;
  expectedStatus: EventRecord["status"];
}

export interface EventStore {
  createEvent(event: EventRecord): Promise<void>;
  upsertEvent(event: EventRecord): Promise<void>;
  readEvent(guildId: string, eventId: string): Promise<EventRecord | null>;
  listEvents(guildId: string): Promise<EventRecord[]>;
  listDueReminders(nowMs: number, limit?: number): Promise<EventReminderDue[]>;
  updateReminderSentAt(input: {
    guildId: string;
    eventId: string;
    reminderId: string;
    sentAtMs: number;
  }): Promise<void>;
  listDueLifecycleEvents(nowMs: number, limit?: number): Promise<EventRecord[]>;
  upsertSignup(signup: EventSignup): Promise<void>;
  deleteSignup(input: {
    guildId: string;
    eventId: string;
    userId: string;
    groupId: string;
  }): Promise<void>;
  listSignups(guildId: string, eventId: string): Promise<EventSignup[]>;
  listUserSignups(guildId: string, eventId: string, userId: string): Promise<EventSignup[]>;
  createEventTeamWithCaptain(input: {
    team: EventTeam;
    membership: EventTeamMembership;
  }): Promise<void>;
  /** Commits one manual Team mutation in a single transaction. */
  commitEventTeamMutation(input: EventTeamMutationCommitInput): Promise<void>;
  /** Commits all membership leaves and team disband side effects in one transaction. */
  commitEventTeamDisband(input: EventTeamDisbandCommitInput): Promise<void>;
  addEventTeamMembership(membership: EventTeamMembership): Promise<void>;
  leaveEventTeamMembership(input: {
    team: EventTeam;
    membershipId: string;
    leftAtMs: number;
  }): Promise<void>;
  listEventTeams(guildId: string, eventId: string): Promise<EventTeam[]>;
  listActiveEventTeamMemberships(guildId: string, eventId: string): Promise<EventTeamMembership[]>;
  updateEventTeam(team: EventTeam): Promise<void>;
  appendEventLifecycleHistory(record: EventLifecycleHistoryRecord): Promise<void>;
  /** Commits lifecycle state and history atomically, revalidating the expected status. */
  commitEventLifecycleTransition(input: EventLifecycleTransitionCommitInput): Promise<void>;
  listEventLifecycleHistory(
    guildId: string,
    eventId: string,
  ): Promise<EventLifecycleHistoryRecord[]>;
  pruneEventLifecycleHistory(nowMs: number, limit?: number): Promise<number>;
  /** Explicitly cascades all Event-owned team, membership, history, and signup rows. */
  deleteEventPermanently(input: { guildId: string; eventId: string }): Promise<void>;
}
