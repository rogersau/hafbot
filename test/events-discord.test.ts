/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Runtime tests compile under tsconfig.tests.json.
import test from "node:test";

import { buildEventMessage, parseEventCustomId } from "../src/events";
import { extractCommandInvocation } from "../src/discord-interactions";
import { ALL_SLASH_COMMAND_DEFINITIONS } from "../src/discord-commands";
import { handleEventsComponentInteraction } from "../src/runtime/events-interaction-handler";
import { handleApplicationCommand } from "../src/runtime/application-command-handler";
import { applicationCommandServices } from "./support/handler-services";
import { ALL_FEATURES_ENABLED } from "../src/runtime/features";

test("Event Team custom ids preserve opaque identifiers", () => {
  assert.deepEqual(parseEventCustomId("event:team-create:event-1:group:alpha"), {
    action: "team-create",
    eventId: "event-1",
    groupId: "group:alpha",
  });
  assert.deepEqual(parseEventCustomId("event:team-leave:event-1"), {
    action: "team-leave",
    eventId: "event-1",
  });
  assert.equal(parseEventCustomId("event:team-join:event-1:team:alpha"), null);
  assert.equal(parseEventCustomId("event:team-accept:event-1:proposal:1"), null);
});

test("team Event messages expose aggregate roster state without identities", () => {
  const message = buildEventMessage(
    {
      guildId: "g",
      id: "event-1",
      title: "Scrim",
      description: "desc",
      status: "scheduled",
      channelId: "c",
      messageId: null,
      threadId: null,
      startsAtMs: 1_000,
      endsAtMs: null,
      signupCutoffAtMs: 500,
      signupMode: "single_choice",
      participationMode: "team",
      requiredTeamSize: 5,
      threadEnabled: false,
      waitlistedMembersJoinThread: false,
      groups: [],
      reminders: [],
      createdAtMs: 0,
      updatedAtMs: 0,
      publishedAtMs: null,
      cancelledAtMs: null,
      endedAtMs: null,
      archivedAtMs: null,
    },
    [],
    {
      teamCount: 2,
      readyTeamCount: 1,
      incompleteTeamCount: 1,
      unassignedCount: 2,
      assignedCount: 8,
      capacity: 10,
    },
  );
  const fields = (message.embeds?.[0] as any)?.fields ?? [];
  assert.match(fields.at(-1).value, /1 ready/);
  assert.match(fields.at(-1).value, /2 unassigned/);
  assert.doesNotMatch(fields.at(-1).value, /<@/);
  assert.ok(
    (message.components as any[]).some((row) =>
      row.components.some((component: any) => component.custom_id === "event:manage:event-1"),
    ),
  );
});

test("/event create-team parses the manual team command", () => {
  assert.deepEqual(
    extractCommandInvocation({
      data: {
        name: "event",
        options: [
          {
            name: "create-team",
            type: 1,
            options: [
              { name: "event_id", value: "event-1" },
              { name: "group_id", value: "group-1" },
              { name: "name", value: "Night Owls" },
            ],
          },
        ],
      },
    } as any),
    {
      commandName: "event",
      subcommandName: "create-team",
      eventId: "event-1",
      teamId: undefined,
      groupId: "group-1",
      name: "Night Owls",
      userId: undefined,
    },
  );
});

test("the Event command exposes only basic manual team subcommands", () => {
  const definition = ALL_SLASH_COMMAND_DEFINITIONS.find((command) => command.name === "event");
  assert.ok(definition);
  assert.ok(definition.options?.some((option) => option.name === "create-team"));
  assert.ok(definition.options?.some((option) => option.name === "view-team"));
  assert.ok(definition.options?.some((option) => option.name === "leave-team"));
  assert.ok(!definition.options?.some((option) => option.name === "rename-team"));
  assert.ok(!definition.options?.some((option) => option.name === "transfer-captain"));
  assert.ok(!definition.options?.some((option) => option.name === "join-team"));
  assert.ok(!definition.options?.some((option) => option.name === "invite"));
});

test("Event Team create button opens the team name modal", async () => {
  const response = await handleEventsComponentInteraction(
    {
      type: 3,
      guild_id: "guild-1",
      member: { user: { id: "user-1" } },
      data: { custom_id: "event:team-create:event-1:group-1" },
    },
    {
      eventsService: {} as any,
    },
  );
  const body = (await response.json()) as any;
  assert.equal(body.type, 9);
  assert.match(body.data.custom_id, /^event:team-create-modal:event-1:group-1$/);
});

test("Event Team management button lists teams without proposal machinery", async () => {
  const response = await handleEventsComponentInteraction(
    {
      type: 3,
      guild_id: "guild-1",
      member: { user: { id: "user-1" } },
      data: { custom_id: "event:manage:event-1" },
    },
    {
      eventsService: {
        getEventTeamManagementView: async () => ({
          signups: [{}],
          teams: [
            {
              id: "team-1",
              name: "Night Owls",
              groupId: "group-1",
              captainUserId: "captain-1",
              status: "active",
              rosterCount: 2,
              readiness: { ready: true, reasons: [] },
              openPlaces: 0,
            },
          ],
        }),
      } as any,
    },
  );

  const body = (await response.json()) as any;
  assert.match(body.data.content, /Night Owls/);
  assert.doesNotMatch(body.data.content, /Pending proposals/);
  assert.ok(body.data.content.length <= 2_000);
});

test("/event manage shows the caller's team without proposal actions", async () => {
  const response = await handleApplicationCommand(
    {
      type: 2,
      guild_id: "guild-1",
      member: { user: { id: "captain-1" } },
      data: {
        name: "event",
        options: [
          {
            name: "manage",
            type: 1,
            options: [{ name: "event_id", value: "event-1" }],
          },
        ],
      },
    },
    {} as any,
    "bot-token",
    ALL_FEATURES_ENABLED,
    {
      services: applicationCommandServices({
        eventsService: {
          getEventTeamManagementView: async () => ({
            membership: { teamId: "team-1" },
            teams: [],
          }),
        } as any,
      }),
    },
  );

  const body = (await response.json()) as any;
  assert.match(body.data.content, /Your Event Team: team-1/);
  assert.doesNotMatch(body.data.content, /proposal/i);
  assert.ok(body.data.content.length <= 2_000);
});
