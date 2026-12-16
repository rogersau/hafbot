import { isRecord } from "../../../unknown-parse";
import { defineGatewayEventHandler } from "../define-handler";

export const communityToolsGatewayHandler = defineGatewayEventHandler(
  ["operations"],
  ["communityTools"],
  {
    key: "community-tools",
    eventTypes: ["MESSAGE_CREATE"],
    order: 6,
    async handle({ stores, operations }, envelope) {
      const data = envelope.data;
      if (!isRecord(data) || typeof data.guild_id !== "string") return;
      if (envelope.type !== "MESSAGE_CREATE") return;
      if (
        !stores.communityTools ||
        !isRecord(data.author) ||
        typeof data.author.id !== "string" ||
        data.author.bot === true ||
        data.webhook_id ||
        typeof data.channel_id !== "string" ||
        typeof data.id !== "string" ||
        typeof data.content !== "string"
      )
        return;
      await stores.communityTools.onMessage(
        {
          guildId: data.guild_id,
          channelId: data.channel_id,
          messageId: data.id,
          userId: data.author.id,
          content: data.content,
          eventKey: envelope.eventKey,
          receivedAtMs: envelope.receivedAtMs ?? Date.now(),
        },
        operations,
      );
    },
  },
);
