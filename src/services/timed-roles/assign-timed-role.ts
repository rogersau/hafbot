import { DiscordApiError } from "../../discord";
import type { TimedRoleAssignment } from "../../types";
import type { TimedRoleStore } from "../../runtime/contracts/timed-role-store";

/**
 * A definite Discord rejection means the role mutation did not happen. Transport
 * failures, timeouts and server errors leave the external outcome unknown.
 */
export function roleMutationMayHaveApplied(error: unknown): boolean {
  return !(error instanceof DiscordApiError) || error.status >= 500 || error.status === 408;
}

export class TimedRoleAssignmentOutcomeUnknownError extends Error {
  constructor() {
    super(
      "The timed role assignment outcome is unknown. The assignment was retained and will expire normally. Check the member's roles before retrying.",
    );
    this.name = "TimedRoleAssignmentOutcomeUnknownError";
  }
}

export async function assignTimedRole(
  store: Pick<TimedRoleStore, "upsertTimedRole" | "deleteTimedRole">,
  addRoleToMember: (guildId: string, userId: string, roleId: string) => Promise<void>,
  assignment: TimedRoleAssignment,
  readMemberRoleIds?: (guildId: string, userId: string) => Promise<string[]>,
): Promise<void> {
  await store.upsertTimedRole(assignment);

  try {
    await addRoleToMember(assignment.guildId, assignment.userId, assignment.roleId);
  } catch (error) {
    if (roleMutationMayHaveApplied(error) && readMemberRoleIds) {
      let memberRoleIds: string[] | null = null;
      try {
        memberRoleIds = await readMemberRoleIds(assignment.guildId, assignment.userId);
      } catch {
        // Keep the durable assignment so normal expiry can reconcile the unknown grant.
      }
      if (memberRoleIds?.includes(assignment.roleId)) return;
      if (memberRoleIds === null) {
        throw new TimedRoleAssignmentOutcomeUnknownError();
      }
    }
    try {
      await store.deleteTimedRole({
        guildId: assignment.guildId,
        userId: assignment.userId,
        roleId: assignment.roleId,
      });
    } catch {
      throw new Error("Failed to assign the timed role, and rollback failed.");
    }
    throw error;
  }
}
