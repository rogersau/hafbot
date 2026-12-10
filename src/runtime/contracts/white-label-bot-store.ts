import type { WhiteLabelBot } from "../../types";

export interface WhiteLabelBotStore {
  /** Prefer the active identity; otherwise the newest non-decommissioned record, then history. */
  readWhiteLabelBot(guildId: string): Promise<WhiteLabelBot | null>;
  listActiveWhiteLabelBots(): Promise<WhiteLabelBot[]>;
  upsertWhiteLabelBot(record: WhiteLabelBot): Promise<void>;
}
