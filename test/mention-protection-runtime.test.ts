/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Test compiled via tsconfig.tests.json.
import test from "node:test";

import { createMentionProtectionMessageDependencies } from "../src/runtime/mention-protection-runtime";
import type { GatewayDiscordCapabilities } from "../src/runtime/gateway-events/discord-capabilities";
import type { TimedRoleAssignment } from "../src/types";

function createDependencies(options: {
  memberRoles: string[] | null;
  assignments: TimedRoleAssignment[];
  deletedRoles: string[];
  addRole: () => Promise<void>;
}) {
  return createMentionProtectionMessageDependencies(
    { BOT_USER_ID: "bot", DISCORD_BOT_TOKEN: "token" },
    {
      mentionProtection: {} as never,
      entitlement: {} as never,
      timedRole: {
        upsertTimedRole: async (entry: TimedRoleAssignment) => {
          options.assignments.push(entry);
        },
        deleteTimedRole: async (key: { guildId: string; userId: string; roleId: string }) => {
          options.deletedRoles.push(key.roleId);
        },
      } as never,
      audit: {} as never,
    },
    {
      addGuildMemberRole: options.addRole,
      fetchGuildMember: async () =>
        options.memberRoles === null ? null : { roles: options.memberRoles },
    } as unknown as GatewayDiscordCapabilities,
  );
}

const assignment: TimedRoleAssignment = {
  guildId: "guild-1",
  userId: "user-1",
  roleId: "role-timed",
  durationInput: "1h",
  expiresAtMs: 1_700_000_000_000,
};

test("Mention Protection retains a possibly granted timed role when the add response is lost", async () => {
  const assignments: TimedRoleAssignment[] = [];
  const deletedRoles: string[] = [];
  const dependencies = createDependencies({
    memberRoles: ["role-timed"],
    assignments,
    deletedRoles,
    addRole: async () => {
      throw new Error("socket hang up");
    },
  });

  await dependencies.assignTimedRole(assignment);

  assert.deepEqual(
    assignments.map((entry) => entry.roleId),
    ["role-timed"],
  );
  assert.deepEqual(deletedRoles, []);
});

test("Mention Protection rolls back a failed timed role add when the member lacks the role", async () => {
  const assignments: TimedRoleAssignment[] = [];
  const deletedRoles: string[] = [];
  const dependencies = createDependencies({
    memberRoles: [],
    assignments,
    deletedRoles,
    addRole: async () => {
      throw new Error("socket hang up");
    },
  });

  await assert.rejects(dependencies.assignTimedRole(assignment), /socket hang up/);

  assert.deepEqual(
    assignments.map((entry) => entry.roleId),
    ["role-timed"],
  );
  assert.deepEqual(deletedRoles, ["role-timed"]);
});
