import type { GuildPermissionContext } from "../runtime/admin-permissions";
import type { GatewayEventOperationRunner } from "../runtime/gateway-event-idempotency";
import { deriveGatewayOperationNonce } from "../runtime/gateway-event-idempotency";
import type { DiscordInteraction } from "../runtime/app-types";
import { isRecord } from "../unknown-parse";
import {
  CommunityToolsError,
  matchesReply,
  parseCommunityConfig,
  recurringOccurrence,
  type AutomationConfig,
  type CommunityFeature,
  type CommunityMessage,
} from "./config";
import type { CommunityToolsStore, CommunityDelivery } from "./store";

export interface CommunityMember {
  roles: string[];
  bot: boolean;
}

export interface CommunityDiscord {
  resources(): Promise<GuildPermissionContext>;
  member(userId: string): Promise<CommunityMember | null>;
  send(channelId: string, content: string, roleIds: string[], nonce: string): Promise<void>;
  validateChannel(channelId: string): Promise<void>;
}
export interface CommunityToolsOptions {
  store: CommunityToolsStore;
  discordForGuild(guildId: string): Promise<CommunityDiscord>;
  operationsFor(eventKey: string): GatewayEventOperationRunner;
  isSuspended(guildId: string): Promise<boolean>;
  now?: () => number;
}
export class CommunityToolsService {
  readonly store: CommunityToolsStore;
  constructor(private readonly options: CommunityToolsOptions) {
    this.store = options.store;
  }
  private now() {
    return this.options.now?.() ?? Date.now();
  }
  async read(guildId: string, feature: CommunityFeature) {
    return this.store.read(guildId, feature);
  }
  async dashboard(guildId: string, feature: CommunityFeature) {
    const [snapshot, status] = await Promise.all([
      this.read(guildId, feature),
      this.store.status(guildId),
    ]);
    return { ...snapshot, status };
  }
  async save(guildId: string, feature: CommunityFeature, value: unknown, revision: number) {
    const config = parseCommunityConfig(feature, value);
    const discord = await this.options.discordForGuild(guildId);
    const resources = await discord.resources();
    const roles = new Set(resources.roles.map((role) => role.id));
    const requireRoles = (ids: string[]) => {
      if (ids.some((roleId) => !roles.has(roleId)))
        throw new CommunityToolsError("One of the selected roles no longer exists in this server.");
    };
    for (const command of config.commands) {
      requireRoles(command.requiredRoleIds);
      for (const channel of command.channelIds) await discord.validateChannel(channel);
    }
    for (const schedule of config.schedules) {
      requireRoles(schedule.notifyRoleIds);
      await discord.validateChannel(schedule.channelId);
    }
    return this.store.save(guildId, feature, config, revision);
  }

  async onMessage(
    message: CommunityMessage,
    operations: GatewayEventOperationRunner,
  ): Promise<void> {
    if (
      this.now() - message.receivedAtMs > 5 * 60000 ||
      (await this.options.isSuspended(message.guildId))
    )
      return;
    const { config } = (await this.read(message.guildId, "automation")) as {
      config: AutomationConfig;
    };
    if (!config.enabled) return;
    const discord = await this.options.discordForGuild(message.guildId);
    const member = await discord.member(message.userId);
    if (!member || member.bot) return;
    for (const command of config.commands) {
      if (
        !command.enabled ||
        !matchesReply(message.content, command.trigger, command.match) ||
        !eligible(command, member.roles, message.channelId)
      )
        continue;
      const allowed = await operations.runResult(`community:reply:${command.id}:cooldown`, () =>
        this.store.claim(
          `reply:${message.guildId}:${command.id}:${message.userId}`,
          this.now() + command.cooldownSeconds * 1000,
          this.now(),
        ),
      );
      if (allowed)
        await operations.run(`community:reply:${command.id}`, () =>
          discord.send(
            message.channelId,
            renderReply(command.response, message.userId),
            [],
            deriveGatewayOperationNonce(message.eventKey, `community:reply:${command.id}`),
          ),
        );
      break;
    }
  }
  async customReply(input: {
    guildId: string;
    userId: string;
    channelId: string;
    name: string;
    interactionId: string;
  }): Promise<string> {
    const { config } = (await this.read(input.guildId, "automation")) as {
      config: AutomationConfig;
    };
    const command = config.commands.find((item) => item.id === input.name && item.enabled);
    if (!config.enabled || !command)
      throw new CommunityToolsError("That custom command is not available.", 404);
    const member = await (await this.options.discordForGuild(input.guildId)).member(input.userId);
    if (!member || member.bot || !eligible(command, member.roles, input.channelId))
      throw new CommunityToolsError("This command is not available to you in this channel.", 403);
    const ops = this.options.operationsFor(`custom:${input.interactionId}`);
    const allowed = await ops.runResult("cooldown", () =>
      this.store.claim(
        `reply:${input.guildId}:${command.id}:${input.userId}`,
        this.now() + command.cooldownSeconds * 1000,
        this.now(),
      ),
    );
    if (!allowed)
      throw new CommunityToolsError("Please wait before using this command again.", 429);
    return renderReply(command.response, input.userId);
  }
  async sweep(signal?: AbortSignal): Promise<void> {
    const now = this.now();
    for (const { guildId, config, revision, updatedAtMs } of await this.store.enabled(
      "automation",
    )) {
      signal?.throwIfAborted();
      if (await this.options.isSuspended(guildId)) continue;
      for (const schedule of (config as AutomationConfig).schedules) {
        if (!schedule.enabled) continue;
        const occurrence = recurringOccurrence(now, schedule.startsAtMs, schedule.intervalMinutes);
        if (occurrence === null || occurrence < updatedAtMs) continue;
        await this.store.enqueue({
          id: `schedule:${guildId}:${schedule.id}:${occurrence}`,
          guildId,
          feature: "automation",
          itemId: schedule.id,
          channelId: schedule.channelId,
          content: schedule.content,
          roleIds: schedule.notifyRoleIds,
          createdAtMs: occurrence,
          configRevision: revision,
        });
      }
    }
    for (const delivery of await this.store.deliveries(now)) {
      signal?.throwIfAborted();
      await this.deliver(delivery, signal);
    }
    await this.store.prune(now);
  }

  private async deliver(
    delivery: CommunityDelivery & { token: string },
    signal?: AbortSignal,
  ): Promise<void> {
    if (await this.options.isSuspended(delivery.guildId)) {
      await this.store.finishDelivery(delivery.id, delivery.token, "cancelled");
      return;
    }
    const { config, revision } = await this.read(delivery.guildId, delivery.feature);
    const current = config.schedules.find((item) => item.id === delivery.itemId);
    if (
      !config.enabled ||
      revision !== delivery.configRevision ||
      !current?.enabled ||
      current.channelId !== delivery.channelId
    ) {
      await this.store.finishDelivery(delivery.id, delivery.token, "cancelled");
      return;
    }
    try {
      const discord = await this.options.discordForGuild(delivery.guildId);
      const { botUserId } = await discord.resources();
      signal?.throwIfAborted();
      if (!(await this.store.bindDeliveryBot(delivery.id, delivery.token, botUserId, revision))) {
        await this.store.finishDelivery(
          delivery.id,
          delivery.token,
          "cancelled",
          "Settings, delivery ownership or bot identity changed; this delivery was not replayed.",
        );
        return;
      }
      signal?.throwIfAborted();
      await discord.send(
        delivery.channelId,
        delivery.content,
        delivery.roleIds.filter((id) => current.notifyRoleIds.includes(id)),
        deriveGatewayOperationNonce(delivery.id, "community:delivery"),
      );
      await this.store.finishDelivery(delivery.id, delivery.token, "delivered");
    } catch {
      signal?.throwIfAborted();
      await this.store.finishDelivery(
        delivery.id,
        delivery.token,
        "pending",
        "Discord could not accept the message. Check channel permissions.",
      );
    }
  }
  async handleInteraction(interaction: DiscordInteraction): Promise<Response | null> {
    if (
      !isRecord(interaction.data) ||
      typeof interaction.data.name !== "string" ||
      interaction.data.name !== "custom"
    )
      return null;
    const reply = (content: string) =>
      Response.json({
        type: 4,
        data: { content: content.slice(0, 1950), flags: 64, allowed_mentions: { parse: [] } },
      });
    const guildId = interaction.guild_id;
    const actorId = interaction.member?.user?.id ?? interaction.user?.id;
    if (!guildId || !actorId || !interaction.id || !interaction.channel_id)
      return reply("This command can only be used in a server.");
    if (await this.options.isSuspended(guildId))
      return reply("Service unavailable for this server.");
    try {
      const options = Array.isArray(interaction.data.options)
        ? interaction.data.options.filter(isRecord)
        : [];
      const command = options.find((item) => item.type === 1);
      const values =
        command && Array.isArray(command.options) ? command.options.filter(isRecord) : options;
      const string = (key: string) => {
        const value = values.find((item) => item.name === key)?.value;
        return typeof value === "string" ? value : undefined;
      };
      return reply(
        await this.customReply({
          guildId,
          userId: actorId,
          channelId: interaction.channel_id,
          name: string("name") ?? "",
          interactionId: interaction.id,
        }),
      );
    } catch (error) {
      if (error instanceof CommunityToolsError) return reply(error.message);
      throw error;
    }
  }
}
function eligible(
  command: { channelIds: string[]; requiredRoleIds: string[] },
  roles: string[],
  channelId: string,
) {
  return (
    (!command.channelIds.length || command.channelIds.includes(channelId)) &&
    (!command.requiredRoleIds.length || command.requiredRoleIds.some((id) => roles.includes(id)))
  );
}
function renderReply(content: string, userId: string) {
  return content.replaceAll("{user}", `<@${userId}>`).slice(0, 1800);
}
