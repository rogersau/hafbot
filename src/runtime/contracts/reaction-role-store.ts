import type { ReactionRolePanel } from "../../reaction-roles";

export interface ReactionRoleStore {
  readPanel(guildId: string, panelId?: string): Promise<ReactionRolePanel | null>;
  listPanels(guildId: string): Promise<ReactionRolePanel[]>;
  readPanelByMessage(
    guildId: string,
    channelId: string,
    messageId: string,
  ): Promise<ReactionRolePanel | null>;
  savePanel(panel: ReactionRolePanel): Promise<boolean>;
  deletePanel(guildId: string, panelId?: string): Promise<boolean>;
  readRestrictedRoleIds(guildId: string): Promise<Set<string>>;
  isRoleSuspended(guildId: string, userId: string, roleId: string): Promise<boolean>;
}
