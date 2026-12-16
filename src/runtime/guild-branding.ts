export interface GuildBrandingResolver {
  resolveFooterText(guildId: string | undefined): Promise<string>;
  resolveBotDisplayName(guildId: string | undefined): Promise<string>;
}

export function createGuildBrandingResolver(): GuildBrandingResolver {
  return {
    async resolveFooterText() {
      return "hafbot.xyz";
    },
    async resolveBotDisplayName() {
      return "HAF Bot";
    },
  };
}
