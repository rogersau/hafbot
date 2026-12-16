import { createSqliteGatewayClient } from "./sqlite-gateway-client";
import type { GatewayController } from "../../../../src/runtime/contracts";

type GatewayNamespaceLike = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
};

export interface GatewayBotControllerOptions {
  enabled: boolean;
  standardBotToken: string;
  gatewayNamespace: GatewayNamespaceLike;
}

export function createGatewayBotController(
  options: GatewayBotControllerOptions,
): GatewayController {
  return {
    async start(): Promise<unknown> {
      if (!options.enabled) {
        return { enabled: false };
      }
      return createIdentityController(options, "standard", options.standardBotToken).start();
    },
    async status(): Promise<unknown> {
      if (!options.enabled) return { enabled: false };
      return createIdentityController(options, "standard", options.standardBotToken).status();
    },
    async stop(): Promise<unknown> {
      try {
        return await createIdentityController(options, "standard").stop();
      } catch (error) {
        throw new AggregateError([error], "One or more Gateway identities could not be stopped.");
      }
    },
  };
}

function createIdentityController(
  options: GatewayBotControllerOptions,
  identityId: string,
  discordBotToken?: string,
  botUserId?: string,
) {
  const stub = options.gatewayNamespace.get(options.gatewayNamespace.idFromName(identityId));
  return createSqliteGatewayClient(stub, {
    botIdentityId: identityId,
    botUserId,
    discordBotToken,
  });
}
