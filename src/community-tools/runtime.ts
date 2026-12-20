import { createPostgresGatewayEventOperationStore } from "../runtime/postgres/postgres-gateway-event-operation-store";
import type { PostgresDatabaseCapability } from "../runtime/postgres/postgres-capability";
import type { RuntimeStores } from "../runtime/app-types";
import { createGatewayEventOperationRunner } from "../runtime/gateway-event-idempotency";
import { GuildServicePolicy } from "../runtime/guild-service-policy";
import { CommunityToolsStore } from "./store";
import { CommunityToolsService } from "./service";
import { createCommunityDiscord } from "./discord";

export function createCommunityToolsRuntime(options: {
  database: PostgresDatabaseCapability;
  stores: RuntimeStores;
  discordBotToken: string;
  discordBotUserId: string;
  wardogsGold?: import("../wardogs/gold-data").WardogsGoldData;
}) {
  const operations = createPostgresGatewayEventOperationStore(options.database);
  const policy = new GuildServicePolicy(options.stores.guildServiceSuspensions);
  return new CommunityToolsService({
    store: new CommunityToolsStore(options.database),
    discordForGuild: async (guildId) =>
      createCommunityDiscord(guildId, options.discordBotToken, options.discordBotUserId),
    operationsFor: (eventKey) => createGatewayEventOperationRunner({ eventKey, store: operations }),
    isSuspended: (guildId) => policy.isGuildSuspended(guildId),
    wardogsGold: options.wardogsGold,
  });
}
