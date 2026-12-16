import { type GatewayCommerceLifecycle } from "../gateway-commerce-lifecycle";

import type { GuildResourceValidator } from "../../discord/guild-resource-validator";
import type { CreateChannelMessageInput } from "../../discord/messages";
import type { Env } from "../../env";
import { withDiscordE2eActors } from "../discord-e2e-actors";
import { isRecord } from "../../unknown-parse";

import { createGuildBrandingResolver } from "../guild-branding";
import {
  createGatewayEventOperationRunner,
  deriveGatewayOperationNonce,
  type GatewayEventOperationRunner,
  type GatewayEventOperationStore,
} from "../gateway-event-idempotency";
import { parseFeatureFlags } from "../features";
import { createMentionProtectionMessageDependencies } from "../mention-protection-runtime";
import type {
  GatewayEventCapabilities,
  GatewayEventEnvelope,
  GatewayEventQueueLogger,
  GatewayEventStores,
} from "./contracts";
import { createGatewayDiscordCapabilities } from "./discord-capabilities";
import { postMemberAuditEvent } from "../../services/guild-audit-log-service";

import {
  createEnvironmentProductAnalytics,
  withGuildAnalyticsPreference,
  withProductAnalyticsWaitUntil,
} from "../../product-analytics";
import { createComponentIdSigner } from "../../security/component-id-signer";
import { signSensitiveMessageComponentIds } from "../../security/sensitive-component-ids";
import {
  createMemberVerificationService,
  type MemberVerificationService,
} from "../../services/member-verification-service";

export interface GatewayEventDependencies {
  guildResources?: GuildResourceValidator;
  waitUntil?: (promise: Promise<unknown>) => void;
  stores: GatewayEventStores;
  operationStore: GatewayEventOperationStore;
  commerceLifecycle?: GatewayCommerceLifecycle;
}

export async function createGatewayEventCapabilities(
  envelope: GatewayEventEnvelope,
  env: Env,
  logger: GatewayEventQueueLogger,
  dependencies: GatewayEventDependencies,
): Promise<GatewayEventCapabilities | null> {
  const discordBotToken = env.DISCORD_BOT_TOKEN;
  const botEnv = env;
  const branding = createGuildBrandingResolver();
  const actorView = (discord: ReturnType<typeof createGatewayDiscordCapabilities>) =>
    withDiscordE2eActors(
      discord,
      env.discordE2eActors,
      extractGatewayGuildId(envelope) ?? "",
      envelope.botUserId ?? env.BOT_USER_ID,
    );
  const discord = actorView(
    createGatewayDiscordCapabilities(discordBotToken, dependencies.guildResources),
  );
  const stores = dependencies.stores;
  const preferenceAwareProductAnalytics = withGuildAnalyticsPreference(
    createEnvironmentProductAnalytics(env),
    (guildId) => stores.productAnalyticsPreferences.readEnabled(guildId),
  );
  const features = parseFeatureFlags(env);
  const operations = createEnvelopeOperationRunner(envelope, logger, dependencies.operationStore);
  const memberVerificationService = createGatewayMemberVerificationService({
    envelope,
    botEnv,
    features,
    stores,
    discord,
    branding,
  });
  return {
    env,
    botEnv,
    features,
    operations,
    commerceLifecycle: dependencies.commerceLifecycle ?? null,
    discord,
    mentionProtection: createMentionProtectionMessageDependencies(botEnv, stores, discord),
    stores,
    memberVerificationService,
    productAnalytics: dependencies.waitUntil
      ? withProductAnalyticsWaitUntil(preferenceAwareProductAnalytics, dependencies.waitUntil)
      : preferenceAwareProductAnalytics,
    resolveBotDisplayName: (guildId) => branding.resolveBotDisplayName(guildId),
    resolveFooterText: (guildId) => branding.resolveFooterText(guildId),
  };
}

function createGatewayMemberVerificationService(input: {
  envelope: GatewayEventEnvelope;
  botEnv: Env;
  features: ReturnType<typeof parseFeatureFlags>;
  stores: GatewayEventStores;
  discord: ReturnType<typeof createGatewayDiscordCapabilities>;
  branding: ReturnType<typeof createGuildBrandingResolver>;
}): MemberVerificationService | null {
  const { envelope, botEnv, features, stores, discord, branding } = input;
  const guildId = extractGatewayGuildId(envelope);
  if (envelope.type !== "GUILD_MEMBER_ADD" || !features.memberVerification || !guildId) {
    return null;
  }

  const componentIdSigner = botEnv.COMPONENT_ID_SIGNING_SECRET
    ? createComponentIdSigner({
        currentSecret: botEnv.COMPONENT_ID_SIGNING_SECRET,
        previousSecret: botEnv.COMPONENT_ID_PREVIOUS_SIGNING_SECRET,
      })
    : undefined;

  return createMemberVerificationService({
    store: stores.memberVerification,
    guildEntitlementStore: stores.entitlement,
    guildResources: discord.guildResources,
    guildAuditLogStore: stores.audit,
    discordBotToken: botEnv.DISCORD_BOT_TOKEN,
    addGuildMemberRole: (nextGuildId, userId, roleId) =>
      discord.addGuildMemberRole(nextGuildId, userId, roleId),
    guildMemberHasRole: (nextGuildId, userId, roleId) =>
      discord.guildMemberHasRole(nextGuildId, userId, roleId),
    resolveGuildName: async (nextGuildId) => {
      try {
        return (await discord.fetchGuildSummary(nextGuildId)).name;
      } catch {
        return null;
      }
    },
    sendUserDm: async (userId, body) =>
      discord.createUserDmMessage(
        userId,
        withGatewayMessageNonce(
          await signSensitiveMessageComponentIds(body, componentIdSigner, {
            guildId,
            actorUserId: userId,
            expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
          }),
          envelope.eventKey,
          "member-add:verification-role:dm",
          userId,
        ),
      ),
    createChannelMessage: (channelId, body) =>
      discord.createChannelMessage(
        channelId,
        withGatewayMessageNonce(
          body,
          envelope.eventKey,
          "member-add:verification-role:message",
          channelId,
        ),
      ),
    editChannelMessage: (channelId, messageId, body) =>
      discord.editChannelMessage(channelId, messageId, body).then(() => undefined),
    resolveFooterText: (nextGuildId) => branding.resolveFooterText(nextGuildId),
    platformLinkStore: stores.platformLink,
    steamLinkAvailable: features.steamLink,
    postAudit: (eventId, data) =>
      postMemberAuditEvent(
        eventId,
        data,
        stores.audit,
        botEnv.DISCORD_BOT_TOKEN,
        true,
        deriveGatewayOperationNonce(
          envelope.eventKey,
          `member-add:verification-role:audit:${eventId}`,
        ),
      ),
  });
}

export function withGatewayMessageNonce(
  body: CreateChannelMessageInput,
  eventKey: string,
  handlerKey: string,
  destinationId: string,
): CreateChannelMessageInput {
  return {
    ...body,
    nonce: deriveGatewayOperationNonce(eventKey, `${handlerKey}:${destinationId}`),
    enforce_nonce: true,
  };
}

export function createEnvelopeOperationRunner(
  envelope: GatewayEventEnvelope,
  logger: GatewayEventQueueLogger,
  operationStore: GatewayEventOperationStore,
): GatewayEventOperationRunner {
  return createGatewayEventOperationRunner({
    eventKey: envelope.eventKey,
    store: operationStore,
    emit(event) {
      logger.info?.("gateway_event_idempotency", event);
    },
  });
}

function extractGatewayGuildId(envelope: GatewayEventEnvelope): string | null {
  if (!isRecord(envelope.data)) return null;
  const guildId = envelope.data.guild_id;
  if (typeof guildId === "string" && guildId) return guildId;
  if (envelope.type === "GUILD_CREATE" || envelope.type === "GUILD_DELETE") {
    const id = envelope.data.id;
    return typeof id === "string" && id ? id : null;
  }
  return null;
}
