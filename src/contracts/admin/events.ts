import { z } from "zod";
import { adminOperationErrors, defineAdminOperation } from "./core";

const eventQuerySchema = z.object({
  guildId: z.string().min(1).optional(),
});

const eventParamsSchema = z.object({
  guildId: z.string().min(1),
  eventId: z.string().min(1),
});

const signupGroupInputSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  emoji: z.string().nullable().optional(),
  capacity: z.number().int().positive().nullable(),
  waitlistEnabled: z.boolean().optional(),
  allowedRoleIds: z.array(z.string().min(1)).optional(),
  blockedRoleIds: z.array(z.string().min(1)).optional(),
  grantRoleId: z.string().nullable().optional(),
});

const reminderInputSchema = z.object({
  id: z.string().min(1),
  offsetMinutes: z.number().int().min(0),
  audience: z.enum(["signed_up", "waitlisted", "not_signed_up", "channel_public", "signup_group"]),
  signupGroupIds: z.array(z.string().min(1)).optional(),
  message: z.string().max(1000).optional(),
  sentAtMs: z.number().int().nullable().optional(),
});

const eventBodySchema = z.object({
  guildId: z.string().min(1),
  title: z.string().min(1),
  description: z.string().max(2000).optional(),
  channelId: z.string().min(1),
  startsAtMs: z.number().int().positive(),
  endsAtMs: z.number().int().positive().nullable(),
  signupCutoffAtMs: z.number().int().positive().nullable(),
  signupMode: z.enum(["single_choice", "multi_choice"]).optional(),
  participationMode: z.enum(["individual", "team"]).optional(),
  requiredTeamSize: z.number().int().min(2).max(50).nullable().optional(),
  threadEnabled: z.boolean().optional(),
  waitlistedMembersJoinThread: z.boolean().optional(),
  groups: z.array(signupGroupInputSchema).min(1).max(25),
  reminders: z.array(reminderInputSchema).optional(),
});

const updateEventBodySchema = eventBodySchema.extend({ eventId: z.string().min(1) });

const signupBodySchema = eventParamsSchema.extend({
  userId: z.string().min(1),
  groupId: z.string().min(1),
  status: z.enum(["confirmed", "waitlisted"]).optional(),
});

const removeSignupBodySchema = signupBodySchema.omit({ status: true });

const signupGroupSchema = z.object({
  id: z.string(),
  label: z.string(),
  emoji: z.string().nullable(),
  capacity: z.number().int().positive().nullable(),
  waitlistEnabled: z.boolean(),
  allowedRoleIds: z.array(z.string()),
  blockedRoleIds: z.array(z.string()),
  grantRoleId: z.string().nullable(),
});

const reminderSchema = z.object({
  id: z.string(),
  offsetMinutes: z.number().int().min(0),
  audience: z.enum(["signed_up", "waitlisted", "not_signed_up", "channel_public", "signup_group"]),
  signupGroupIds: z.array(z.string()),
  message: z.string(),
  sentAtMs: z.number().int().nullable(),
});

const eventSchema = z.object({
  guildId: z.string(),
  id: z.string(),
  title: z.string(),
  description: z.string(),
  status: z.enum(["draft", "scheduled", "live", "ended", "cancelled", "archived"]),
  channelId: z.string(),
  messageId: z.string().nullable(),
  threadId: z.string().nullable(),
  startsAtMs: z.number().int(),
  endsAtMs: z.number().int().nullable(),
  signupCutoffAtMs: z.number().int(),
  signupMode: z.enum(["single_choice", "multi_choice"]),
  participationMode: z.enum(["individual", "team"]),
  requiredTeamSize: z.number().int().min(2).max(50).nullable(),
  threadEnabled: z.boolean(),
  waitlistedMembersJoinThread: z.boolean(),
  groups: z.array(signupGroupSchema),
  reminders: z.array(reminderSchema),
  createdAtMs: z.number(),
  updatedAtMs: z.number(),
  publishedAtMs: z.number().nullable(),
  cancelledAtMs: z.number().nullable(),
  endedAtMs: z.number().nullable(),
  archivedAtMs: z.number().nullable(),
});

const signupSchema = z.object({
  guildId: z.string(),
  eventId: z.string(),
  userId: z.string(),
  groupId: z.string(),
  status: z.enum(["confirmed", "waitlisted"]),
  createdAtMs: z.number(),
  updatedAtMs: z.number(),
});

const eventTeamSchema = z.object({
  guildId: z.string(),
  eventId: z.string(),
  id: z.string(),
  groupId: z.string(),
  name: z.string(),
  normalizedName: z.string(),
  captainUserId: z.string(),
  status: z.enum(["active", "disbanded"]),
  createdByUserId: z.string(),
  createdAtMs: z.number(),
  updatedAtMs: z.number(),
  disbandedAtMs: z.number().nullable(),
});

const eventTeamMembershipSchema = z.object({
  guildId: z.string(),
  eventId: z.string(),
  id: z.string(),
  teamId: z.string(),
  groupId: z.string(),
  userId: z.string(),
  joinedAtMs: z.number(),
  leftAtMs: z.number().nullable(),
});

const eventTeamReadinessSchema = z.object({
  teamId: z.string(),
  rosterCount: z.number().int().nonnegative(),
  confirmedCount: z.number().int().nonnegative(),
  openPlaces: z.number().int().nonnegative(),
  ready: z.boolean(),
  reasons: z.array(z.enum(["roster_incomplete", "member_waitlisted"])),
});

const eventWithSignupsSchema = z.object({
  event: eventSchema,
  signups: z.array(signupSchema),
  teams: z.array(eventTeamSchema),
  memberships: z.array(eventTeamMembershipSchema),
  integrityWarnings: z.array(z.string()),
  readiness: z.array(eventTeamReadinessSchema),
});

const readErrors = [
  adminOperationErrors.invalidRequest,
  adminOperationErrors.authenticationRequired,
  adminOperationErrors.permissionDenied,
  adminOperationErrors.entitlementRequired,
  adminOperationErrors.unavailable,
  adminOperationErrors.internal,
] as const;
const writeErrors = [
  ...readErrors,
  adminOperationErrors.resourceNotFound,
  adminOperationErrors.conflict,
] as const;
const metadata = {
  tags: ["Events"],
  feature: "events",
  entitlement: "premium-only-features",
} as const;

export const getEvents = defineAdminOperation({
  ...metadata,
  operationId: "events.get",
  method: "GET",
  path: "/admin/api/events",
  summary: "List Events",
  query: eventQuerySchema,
  success: {
    status: 200,
    schema: z.object({
      guildId: z.string(),
      events: z.array(eventWithSignupsSchema),
    }),
    description: "Events, Signup rosters, and Event Teams for the Guild",
  },
  errors: readErrors,
  access: { scope: "guild", mode: "read" },
});

export const createEvent = defineAdminOperation({
  ...metadata,
  operationId: "events.post",
  method: "POST",
  path: "/admin/api/events",
  summary: "Create an Event",
  body: eventBodySchema,
  success: {
    status: 200,
    schema: z.object({ event: eventSchema, signups: z.array(signupSchema) }),
    description: "The created Event and its Signup roster",
  },
  errors: writeErrors,
  access: { scope: "guild", mode: "write" },
});

export const updateEvent = defineAdminOperation({
  ...metadata,
  operationId: "events.put",
  method: "PUT",
  path: "/admin/api/events",
  summary: "Update an Event",
  body: updateEventBodySchema,
  success: {
    status: 200,
    schema: z.object({ event: eventSchema, signups: z.array(signupSchema) }),
    description: "The updated Event and its Signup roster",
  },
  errors: writeErrors,
  access: { scope: "guild", mode: "write" },
});

function eventAction(name: "publish" | "cancel" | "archive") {
  return defineAdminOperation({
    ...metadata,
    operationId: `events${name[0]!.toUpperCase()}${name.slice(1)}.post`,
    method: "POST",
    path: `/admin/api/events/${name}`,
    summary: `${name[0]!.toUpperCase()}${name.slice(1)} an Event`,
    body: eventParamsSchema,
    success: {
      status: 200,
      schema: z.object({ event: eventSchema, signups: z.array(signupSchema) }),
      description: `The ${name}d Event and its Signup roster`,
    },
    errors: writeErrors,
    access: { scope: "guild", mode: "write" },
  });
}

export const publishEvent = eventAction("publish");
export const cancelEvent = eventAction("cancel");
export const archiveEvent = eventAction("archive");

export const addEventSignup = defineAdminOperation({
  ...metadata,
  operationId: "eventsSignup.post",
  method: "POST",
  path: "/admin/api/events/signup",
  summary: "Add or update an Event Signup",
  body: signupBodySchema,
  success: {
    status: 200,
    schema: z.object({ event: eventSchema, signups: z.array(signupSchema) }),
    description: "The Event and updated Signup roster",
  },
  errors: writeErrors,
  access: { scope: "guild", mode: "write" },
});

export const removeEventSignup = defineAdminOperation({
  ...metadata,
  operationId: "eventsRemoveSignup.post",
  method: "POST",
  path: "/admin/api/events/remove-signup",
  summary: "Remove an Event Signup",
  body: removeSignupBodySchema,
  success: {
    status: 200,
    schema: z.object({ event: eventSchema, signups: z.array(signupSchema) }),
    description: "The Event and updated Signup roster",
  },
  errors: writeErrors,
  access: { scope: "guild", mode: "write" },
});

export const createEventTeam = defineAdminOperation({
  ...metadata,
  operationId: "eventsTeam.post",
  method: "POST",
  path: "/admin/api/events/teams",
  summary: "Create an Event Team",
  body: eventParamsSchema.extend({
    userId: z.string().min(1),
    groupId: z.string().min(1),
    name: z.string().min(2).max(40),
  }),
  success: {
    status: 200,
    schema: z.object({ team: eventTeamSchema }),
    description: "The created Event Team",
  },
  errors: writeErrors,
  access: { scope: "guild", mode: "write" },
});

export const assignEventTeamMember = defineAdminOperation({
  ...metadata,
  operationId: "eventsTeamMember.post",
  method: "POST",
  path: "/admin/api/events/teams/members",
  summary: "Assign a participant to an Event Team",
  body: eventParamsSchema.extend({
    teamId: z.string().min(1),
    userId: z.string().min(1),
  }),
  success: {
    status: 200,
    schema: z.object({ membership: eventTeamMembershipSchema }),
    description: "The created Event Team membership",
  },
  errors: writeErrors,
  access: { scope: "guild", mode: "write" },
});

export const overrideEventTeam = defineAdminOperation({
  ...metadata,
  operationId: "eventsTeamOverride.post",
  method: "POST",
  path: "/admin/api/events/teams/override",
  summary: "Override an Event Team roster",
  body: eventParamsSchema.extend({
    teamId: z.string().min(1),
    action: z.enum(["rename", "disband", "transfer_captain", "remove_member"]),
    // Overrides are deliberately impossible to submit without an explicit
    // confirmation from the authenticated administrator.
    confirmed: z.literal(true),
    name: z.string().min(2).max(40).optional(),
    userId: z.string().min(1).optional(),
    newCaptainUserId: z.string().min(1).optional(),
  }),
  success: {
    status: 200,
    schema: z.object({ team: eventTeamSchema, membership: eventTeamMembershipSchema.optional() }),
    description: "The updated Event Team and optional membership",
  },
  errors: writeErrors,
  access: { scope: "guild", mode: "write" },
});

export const exportEventRoster = defineAdminOperation({
  ...metadata,
  operationId: "eventsRosterExport.get",
  method: "GET",
  path: "/admin/api/events/roster-export",
  summary: "Export an Event roster as CSV",
  query: eventParamsSchema,
  success: {
    status: 200,
    schema: z.object({ filename: z.string().min(1), csv: z.string() }),
    description: "The operational Event roster CSV",
  },
  errors: readErrors,
  access: { scope: "guild", mode: "read" },
});

export const eventsContracts = {
  get: getEvents,
  create: createEvent,
  update: updateEvent,
  publish: publishEvent,
  cancel: cancelEvent,
  archive: archiveEvent,
  signup: addEventSignup,
  removeSignup: removeEventSignup,
  createTeam: createEventTeam,
  assignTeamMember: assignEventTeamMember,
  overrideTeam: overrideEventTeam,
  exportRoster: exportEventRoster,
} as const;
