import { fetchDiscordChannel } from "../discord/guilds";
import type { DiscordChannelResource } from "../discord/guilds";
import { fetchGuildMember } from "../discord/members";
import { createChannelMessage } from "../discord/messages";
import {
  getChannelPermissions,
  hasPermission,
  loadGuildPermissionContext,
} from "../runtime/admin-permissions";
import { CommunityToolsError } from "./config";
import type { CommunityDiscord } from "./service";

export function createCommunityDiscord(
  guildId: string,
  token: string,
  botUserId: string,
): CommunityDiscord {
  let resourcePromise: ReturnType<typeof loadGuildPermissionContext> | undefined;
  const resources = () =>
    (resourcePromise ??= loadGuildPermissionContext(guildId, botUserId, token));
  const member = async (userId: string) => {
    const value = await fetchGuildMember(guildId, userId, token);
    return value ? { roles: value.roles ?? [], bot: value.user?.bot === true } : null;
  };
  const permissionChannel = async (channel: DiscordChannelResource) => {
    if (channel.guild_id !== guildId)
      throw new CommunityToolsError("Choose a channel in this server.", 403);
    if (![10, 11, 12].includes(channel.type)) return channel;
    if (!channel.parent_id)
      throw new CommunityToolsError("The thread's parent channel is unavailable.", 403);
    // Threads inherit overwrites from their parent, including staff permissions.
    const parent = await fetchDiscordChannel(channel.parent_id, token);
    if (parent.guild_id !== guildId || ![0, 5, 15, 16].includes(parent.type))
      throw new CommunityToolsError("The thread's parent channel is unavailable.", 403);
    return parent;
  };
  const validateChannel = async (channelId: string) => {
    const [channel, context] = await Promise.all([
      fetchDiscordChannel(channelId, token),
      resources(),
    ]);
    if (channel.guild_id !== guildId || ![0, 5, 10, 11, 12].includes(channel.type))
      throw new CommunityToolsError("Choose a text channel in this server.");
    const effectiveChannel = await permissionChannel(channel);
    const permissions = getChannelPermissions(context, effectiveChannel);
    if (
      !hasPermission(permissions, 1n << 10n) ||
      !hasPermission(permissions, [10, 11, 12].includes(channel.type) ? 1n << 38n : 1n << 11n)
    )
      throw new CommunityToolsError(
        "HAF Bot needs View Channel and Send Messages in the selected channel.",
      );
    return permissions;
  };
  return {
    resources,
    member,
    async validateChannel(channelId) {
      await validateChannel(channelId);
    },
    async send(channelId, content, roleIds, nonce) {
      await validateChannel(channelId);
      const roles = Array.from(new Set(roleIds));
      const mentions = roles.map((id) => `<@&${id}>`).join(" ");
      await createChannelMessage(
        channelId,
        {
          content: `${mentions}${mentions ? "\n" : ""}${content}`.slice(0, 2000),
          allowed_mentions: { parse: [], roles },
          nonce,
          enforce_nonce: true,
        },
        token,
      );
    },
  };
}
