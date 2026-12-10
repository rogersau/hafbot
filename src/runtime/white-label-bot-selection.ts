import type { WhiteLabelBot } from "../types";

export function selectCurrentWhiteLabelBot(
  records: readonly WhiteLabelBot[],
): WhiteLabelBot | null {
  const newestFirst = [...records].sort((left, right) => right.updatedAtMs - left.updatedAtMs);
  // Staging or updating another identity must not displace the bot still serving the Guild.
  return (
    newestFirst.find((record) => record.status === "active") ??
    newestFirst.find((record) => record.status !== "decommissioned") ??
    newestFirst[0] ??
    null
  );
}
