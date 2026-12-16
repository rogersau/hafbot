import type { Cache } from "./discord-json-cache";
import type { QueueProducer } from "./queue-types";
import { addGuildMemberRole, createChannelMessage, removeGuildMemberRole } from "../discord";
import {
  createForumThread,
  createMessageThread,
  modifyThread,
  removeThreadMember,
} from "../discord/threads";
import {
  addThreadMember,
  createLfgPrivateVoiceChannel,
  modifyChannel,
  updateLfgPrivateVoiceChannelAccess,
} from "../discord/channels";
import {
  createUserDmMessage,
  deleteChannel,
  deleteChannelMessage,
  editChannelMessage,
} from "../discord/messages";
import { fetchGuildSummary, listGuildRoles } from "../discord/guilds";
import {
  createDiscordGuildResourceValidator,
  type GuildResourceValidator,
} from "../discord/guild-resource-validator";
import { fetchGuildMember, guildMemberHasRole } from "../discord/members";
import { BlocklistService } from "../services/blocklist-service";
import { LfgService } from "../services/lfg-service";
import { EventsService } from "../services/events-service";
import { EventTeamDeliveryService } from "../services/event-team-delivery-service";
import { MarketplaceService } from "../services/marketplace-service";
import {
  PlayerCountService,
  type PlayerCountStreakReportedStore,
} from "../services/player-count-service";
import { createPlayerCountStatusProviderResolver } from "../services/player-count-status-provider";
import { createSteamWebPlayerCountStatusProvider } from "../services/steam-web-player-count-status-provider";
import {
  createPlatformLinkService,
  type PlatformLinkService,
} from "../services/platform-link-service";
import {
  createPlatformIdentityAdapter,
  createSteamIdentityAdapter,
} from "../services/platform-identity-adapter";
import { TimedRoleService } from "../services/timed-role-service";
import {
  createMemberVerificationService,
  type MemberVerificationService,
} from "../services/member-verification-service";
import { ManagedMessageService } from "../services/managed-message-service";
import { ManagedMediaService } from "../managed-media";
import type { PublicManagedMediaStore } from "../managed-media";
import { MessageTemplateService } from "../services/message-template-service";
import {
  WebhookProxyService,
  type WebhookProxyConfigCache,
} from "../services/webhook-proxy-service";
import {
  BanCaseService,
  type BanCaseSourceCache,
  type ForumTagIds,
} from "../services/ban-case-service";
import { OperationalIncidentService } from "../operations/incidents";
import {
  EvidenceVaultService,
  buildEvidenceVaultPlaceholderMessageWithOptions,
} from "../evidence-vault";
import {
  postMessageAuditEvent,
  postPlayerCountAuditEvent,
} from "../services/guild-audit-log-service";

import type { EvidenceVaultBlobStore, RuntimeStores } from "./app-types";
import type { EvidenceMediaCapability } from "../security/evidence-media-capability";
import type { WebhookCredentialService } from "../security/webhook-credentials/store";
import { createGuildBrandingResolver } from "./guild-branding";
import { createJsonCache } from "./discord-json-cache";
import {
  getCachedGuildTicketResources,
  getCoalescedGuildTicketResources,
} from "./admin-discord-cache";
import type { WhiteLabelBotStore } from "./contracts";
import { GuildServicePolicy } from "./guild-service-policy";
import type { GatewayService } from "../services/gateway-service";
import {
  createDiscordTicketPanelAdapter,
  createTicketPanelService,
} from "../services/tickets/ticket-panel";
import {
  createTicketLifecycle,
  type TicketRecoveryEnvelope,
} from "../services/tickets/ticket-lifecycle";
import type { ComponentIdSigner } from "../security/component-id-signer";
import type { ProductAnalyticsReporter } from "../product-analytics";
import { signSensitiveMessageComponentIds } from "../security/sensitive-component-ids";
import type { reportOperationalEvent } from "../observability/operational-reporter";

export interface ServiceFactory {
  gatewayService?: GatewayService;
  blocklistService: BlocklistService;
  timedRoleService: TimedRoleService;
  marketplaceService: MarketplaceService;
  lfgService: LfgService;
  eventsService: EventsService;
  eventTeamDeliveryService: EventTeamDeliveryService;
  playerCountService: PlayerCountService;
  webhookProxyService: WebhookProxyService;
  platformLinkService: PlatformLinkService;
  evidenceVaultService: EvidenceVaultService;
  banCaseService: BanCaseService;
  memberVerificationService: MemberVerificationService;
  managedMessageService: ManagedMessageService;
  managedMediaService: ManagedMediaService;
  messageTemplateService?: MessageTemplateService;
  operationalIncidentService: OperationalIncidentService;
  ticketPanelService: ReturnType<typeof createTicketPanelService>;
  ticketLifecycle: ReturnType<typeof createTicketLifecycle>;
}

export interface ServiceFactoryOptions {
  banCasesEnabled?: boolean;
  playerCountEnabled?: boolean;
  reportOperationalEvent?: typeof reportOperationalEvent;
  stores: RuntimeStores;
  discordBotToken: string;
  discordBotUserId?: string;
  guildResources?: GuildResourceValidator;
  discordCache?: Cache<string>;
  steamWebApiKey?: string;
  webhookProxyLogPersistenceEnabled?: boolean;
  webhookProxyDeliveryQueue?: QueueProducer<unknown>;
  steamBanLookupQueue?: QueueProducer<unknown>;
  ticketRecoveryQueue?: QueueProducer<TicketRecoveryEnvelope>;
  evidenceVaultBlobs?: EvidenceVaultBlobStore;
  publicManagedMedia?: PublicManagedMediaStore;
  evidenceMediaCapability?: EvidenceMediaCapability;
  webhookCredentialService?: WebhookCredentialService;
  origin?: string;
  publicUrl?: string;
  turnstileSiteKey?: string;
  turnstileSecretKey?: string;
  steamLinkAvailable?: boolean;
  waitUntil?: (promise: Promise<unknown>) => void;
  playerCountStreakReportedStore?: PlayerCountStreakReportedStore;
  whiteLabelBotStore?: WhiteLabelBotStore;
  publicWebhookSourceCaches?: {
    webhookProxy: WebhookProxyConfigCache;
    banCase: BanCaseSourceCache;
  };
  componentIdSigner?: ComponentIdSigner;
  productAnalytics?: ProductAnalyticsReporter;
}

export function createServiceFactory(options: ServiceFactoryOptions): ServiceFactory {
  const guildResources =
    options.guildResources ??
    createDiscordGuildResourceValidator(options.discordBotToken, (guildId) =>
      getCoalescedGuildTicketResources(guildId, options.discordBotToken),
    );
  const guildServicePolicy = new GuildServicePolicy(options.stores.guildServiceSuspensions);
  const evidenceViewCooldownCache = createJsonCache<{ expiresAtMs: number }>(options.discordCache);
  const brandingResolver = createGuildBrandingResolver(options.whiteLabelBotStore);
  const discordMessages = {
    createChannelMessage: (channelId: string, body: Parameters<typeof createChannelMessage>[1]) =>
      signSensitiveMessageComponentIds(body, options.componentIdSigner).then((signed) =>
        createChannelMessage(channelId, signed, options.discordBotToken),
      ),
    editChannelMessage: (
      channelId: string,
      messageId: string,
      body: Parameters<typeof editChannelMessage>[2],
    ) =>
      signSensitiveMessageComponentIds(body, options.componentIdSigner).then((signed) =>
        editChannelMessage(channelId, messageId, signed, options.discordBotToken),
      ),
    deleteChannelMessage: (channelId: string, messageId: string) =>
      deleteChannelMessage(channelId, messageId, options.discordBotToken),
    createUserDmMessage: (userId: string, body: Parameters<typeof createUserDmMessage>[1]) =>
      signSensitiveMessageComponentIds(body, options.componentIdSigner, {
        actorUserId: userId,
        expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
      }).then((signed) => createUserDmMessage(userId, signed, options.discordBotToken)),
    addGuildMemberRole: (guildId: string, userId: string, roleId: string) =>
      addGuildMemberRole(guildId, userId, roleId, options.discordBotToken),
    removeGuildMemberRole: (guildId: string, userId: string, roleId: string) =>
      removeGuildMemberRole(guildId, userId, roleId, options.discordBotToken),
    modifyChannel: (channelId: string, body: { name: string }) =>
      modifyChannel(channelId, body, options.discordBotToken),
    deleteChannel: (channelId: string) => deleteChannel(channelId, options.discordBotToken),
    createPrivateVoiceChannel: (input: Parameters<typeof createLfgPrivateVoiceChannel>[0]) =>
      createLfgPrivateVoiceChannel(input, options.discordBotToken),
    updatePrivateVoiceChannelAccess: (
      input: Parameters<typeof updateLfgPrivateVoiceChannelAccess>[0],
    ) => updateLfgPrivateVoiceChannelAccess(input, options.discordBotToken),
    waitUntil: options.waitUntil,
  };

  const operationalIncidentService = new OperationalIncidentService(
    options.stores.operationalIncidents,
  );
  const eventTeamDeliveryService = new EventTeamDeliveryService({
    store: options.stores.events,
    discord: {
      sendUserDm: (userId, body) => createUserDmMessage(userId, body, options.discordBotToken),
      editChannelMessage: (channelId, messageId, body) =>
        editChannelMessage(channelId, messageId, body, options.discordBotToken),
    },
    observeMetrics: (metrics) => {
      console.info({
        event: "haf.metric",
        metric: "event_team_delivery",
        ...metrics,
      });
    },
  });

  return {
    operationalIncidentService,
    eventTeamDeliveryService,
    ticketPanelService: createTicketPanelService({
      store: options.stores.tickets,
      entitlements: options.stores.guildEntitlements,
      guildResources,
      discord: createDiscordTicketPanelAdapter({
        discordBotToken: options.discordBotToken,
        auditStore: options.stores.guildAuditLog,
        guildResources,
      }),
      recoveryQueue: options.ticketRecoveryQueue,
      configurationRevisions: options.stores.configurationRevisions,
    }),
    ticketLifecycle: createTicketLifecycle({
      tickets: options.stores.tickets,
      blocklist: options.stores.blocklist,
      entitlements: options.stores.guildEntitlements,
      messageTemplates: options.stores.messageTemplates,
      recoveryQueue: options.ticketRecoveryQueue,
      productAnalytics: options.productAnalytics,
    }),
    blocklistService: new BlocklistService(
      options.stores.blocklist,
      (channelId, body) =>
        createChannelMessage(channelId, body, options.discordBotToken).then(() => undefined),
      options.stores.guildEntitlements,
      options.stores.guildAuditLog,
    ),
    timedRoleService: new TimedRoleService(
      options.stores.timedRoles,
      options.discordBotToken,
      guildResources,
      (guildId, userId, roleId) =>
        addGuildMemberRole(guildId, userId, roleId, options.discordBotToken),
      (guildId, userId, roleId) =>
        removeGuildMemberRole(guildId, userId, roleId, options.discordBotToken),
      options.stores.blocklist,
      (channelId, body) =>
        createChannelMessage(channelId, body, options.discordBotToken).then(() => undefined),
      (userId, body) =>
        createUserDmMessage(userId, body, options.discordBotToken).then(() => undefined),
      async (assignment) => {
        const [guild, roles] = await Promise.all([
          fetchGuildSummary(assignment.guildId, options.discordBotToken),
          listGuildRoles(assignment.guildId, options.discordBotToken),
        ]);
        return {
          guildName: guild.name,
          roleName: roles.find((role) => role.id === assignment.roleId)?.name ?? null,
        };
      },
      (guildId) => brandingResolver.resolveFooterText(guildId),
      options.stores.guildAuditLog,
      undefined,
      undefined,
      async (guildId, userId) => {
        const member = await fetchGuildMember(guildId, userId, options.discordBotToken);
        if (!member || !Array.isArray(member.roles)) {
          throw new Error("The selected member is no longer in this Guild.");
        }
        return member.roles;
      },
      async (guildId) => {
        if (!options.discordBotUserId) {
          throw new Error("The Discord bot user is not configured.");
        }
        const member = await fetchGuildMember(
          guildId,
          options.discordBotUserId,
          options.discordBotToken,
        );
        if (!member || !Array.isArray(member.roles)) {
          throw new Error("The bot is no longer in this Guild.");
        }
        return member.roles;
      },
    ),
    marketplaceService: new MarketplaceService(
      options.stores.marketplace,
      discordMessages,
      options.stores.guildAuditLog,
      guildResources,
    ),
    lfgService: new LfgService(
      options.stores.lfg,
      discordMessages,
      options.stores.guildAuditLog,
      guildResources,
      options.productAnalytics,
    ),
    eventsService: new EventsService(
      options.stores.events,
      {
        createChannelMessage: (channelId, body) =>
          createChannelMessage(channelId, body, options.discordBotToken),
        editChannelMessage: (channelId, messageId, body) =>
          editChannelMessage(channelId, messageId, body, options.discordBotToken),
        createThread: (input) => createMessageThread(input, options.discordBotToken),
        addThreadMember: (threadId, userId) =>
          addThreadMember(threadId, userId, options.discordBotToken),
        removeThreadMember: (threadId, userId) =>
          removeThreadMember(threadId, userId, options.discordBotToken),
        addGuildMemberRole: (guildId, userId, roleId) =>
          addGuildMemberRole(guildId, userId, roleId, options.discordBotToken),
        removeGuildMemberRole: (guildId, userId, roleId) =>
          removeGuildMemberRole(guildId, userId, roleId, options.discordBotToken),
      },
      options.stores.guildAuditLog,
      options.stores.guildEntitlements,
      undefined,
      guildResources,
    ),
    playerCountService: new PlayerCountService(options.stores.playerCount, {
      discordBotToken: options.discordBotToken,
      reportOperationalEvent: options.reportOperationalEvent,
      modifyChannel: (channelId, body) => modifyChannel(channelId, body, options.discordBotToken),
      enabled: options.playerCountEnabled,
      isGuildSuspended: (guildId) => guildServicePolicy.isGuildSuspended(guildId),
      resolveStatusProvider: createPlayerCountStatusProviderResolver({
        "steam-web": createSteamWebPlayerCountStatusProvider({ apiKey: options.steamWebApiKey }),
      }),
      streakReportedStore: options.playerCountStreakReportedStore ?? {
        isStreakReported: async () => false,
        markStreakReported: async () => {},
        clearStreakReported: async () => {},
      },
      postPlayerCountAuditEvent: (input) =>
        postPlayerCountAuditEvent(
          "player-count.fetch-failed",
          input,
          options.stores.guildAuditLog,
          options.discordBotToken,
          guildResources,
        ),
      postPlayerCountDeletionAuditEvent: (input) =>
        postPlayerCountAuditEvent(
          "player-count.server-delete",
          input,
          options.stores.guildAuditLog,
          options.discordBotToken,
          guildResources,
        ),
      guildEntitlements: options.stores.guildEntitlements,
      operationalIncidents: operationalIncidentService,
      guildResources,
    }),
    webhookProxyService: new WebhookProxyService(options.stores.webhookProxy, {
      persistDeliveryLogs: options.webhookProxyLogPersistenceEnabled,
      deliveryQueue: options.webhookProxyDeliveryQueue,
      steamBanLookupQueue: options.steamBanLookupQueue,
      waitUntil: options.waitUntil,
      guildEntitlements: options.stores.guildEntitlements,
      isGuildSuspended: (guildId) => guildServicePolicy.isGuildSuspended(guildId),
      credentialService: options.webhookCredentialService,
      operationalIncidents: operationalIncidentService,
      configCache: options.publicWebhookSourceCaches?.webhookProxy,
    }),
    platformLinkService: createPlatformLinkService({
      platformLinkStore: options.stores.platformLink,
      discordBotToken: options.discordBotToken,
      guildEntitlementStore: options.stores.guildEntitlements,
      guildAuditLogStore: options.stores.guildAuditLog,
      guildResources,
      identityAdapters: {
        steam: createSteamIdentityAdapter({ steamWebApiKey: options.steamWebApiKey }),
        xbox: createPlatformIdentityAdapter("xbox"),
      },
      productAnalytics: options.productAnalytics,
      waitUntil: options.waitUntil,
    }),
    evidenceVaultService: new EvidenceVaultService(
      options.stores,
      options.evidenceVaultBlobs,
      {
        deleteMessage: (channelId, messageId) =>
          deleteChannelMessage(channelId, messageId, options.discordBotToken),
        postPlaceholder: (channelId, recordId, hiderDisplayName, hasEvidenceFields, guildId) =>
          signSensitiveMessageComponentIds(
            buildEvidenceVaultPlaceholderMessageWithOptions(
              recordId,
              hiderDisplayName,
              hasEvidenceFields === true,
            ),
            options.componentIdSigner,
            { guildId },
          ).then((body) => createChannelMessage(channelId, body, options.discordBotToken)),
        postAudit: (channelId, body) =>
          createChannelMessage(channelId, body, options.discordBotToken).then(() => undefined),
      },
      undefined,
      undefined,
      undefined,
      {
        get: async (key) => (await evidenceViewCooldownCache.get(key))?.expiresAtMs ?? null,
        put: async (key, expiresAtMs, ttlSeconds) =>
          evidenceViewCooldownCache.put(key, { expiresAtMs }, { ttlSeconds }),
      },
      options.evidenceMediaCapability,
    ),
    banCaseService: new BanCaseService(options.stores.banCases, {
      discord: {
        createForumThread: async (input) =>
          createForumThread(
            {
              ...input,
              message: await signSensitiveMessageComponentIds(
                input.message,
                options.componentIdSigner,
              ),
            },
            options.discordBotToken,
          ),
        createChannelMessage: (channelId, body) =>
          signSensitiveMessageComponentIds(body, options.componentIdSigner).then((signed) =>
            createChannelMessage(channelId, signed, options.discordBotToken).then(() => undefined),
          ),
        editChannelMessage: (channelId, messageId, body) =>
          signSensitiveMessageComponentIds(body, options.componentIdSigner).then((signed) =>
            editChannelMessage(channelId, messageId, signed, options.discordBotToken).then(
              () => undefined,
            ),
          ),
        modifyThread: (threadId, appliedTags) =>
          modifyThread(threadId, { appliedTags }, options.discordBotToken),
        postAudit: (eventId, data) =>
          postMessageAuditEvent(
            eventId,
            {
              guildId: data.guildId,
              channelId: data.channelId,
              messageId: data.messageId,
              content: data.content,
              author: { id: data.authorId },
            },
            options.stores.guildAuditLog,
            options.discordBotToken,
          ),
      },
      guildEntitlements: options.stores.guildEntitlements,
      guildAuditLog: options.stores.guildAuditLog,
      waitUntil: options.waitUntil,
      resolveForumTags: (guildId, forumChannelId) =>
        resolveBanCaseForumTags(guildId, forumChannelId, options.discordBotToken),
      sourceCache: options.publicWebhookSourceCaches?.banCase,
    }),
    memberVerificationService: createMemberVerificationService({
      store: options.stores.memberVerification,
      guildEntitlementStore: options.stores.guildEntitlements,
      guildResources,
      guildAuditLogStore: options.stores.guildAuditLog,
      discordBotToken: options.discordBotToken,
      addGuildMemberRole: (guildId, userId, roleId) =>
        addGuildMemberRole(guildId, userId, roleId, options.discordBotToken),
      guildMemberHasRole: (guildId, userId, roleId) =>
        guildMemberHasRole(guildId, userId, roleId, options.discordBotToken),
      readGuildMember: async (guildId, userId) => {
        const member = await fetchGuildMember(guildId, userId, options.discordBotToken);
        return member ? { ...member.user, id: userId } : null;
      },
      resolveGuildName: async (guildId) => {
        try {
          const guild = await fetchGuildSummary(guildId, options.discordBotToken);
          return guild.name;
        } catch {
          return null;
        }
      },
      sendUserDm: (userId, body) =>
        signSensitiveMessageComponentIds(body, options.componentIdSigner, {
          actorUserId: userId,
          expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
        }).then((signed) => createUserDmMessage(userId, signed, options.discordBotToken)),
      createChannelMessage: (channelId, body) =>
        signSensitiveMessageComponentIds(body, options.componentIdSigner).then((signed) =>
          createChannelMessage(channelId, signed, options.discordBotToken),
        ),
      editChannelMessage: (channelId, messageId, body) =>
        signSensitiveMessageComponentIds(body, options.componentIdSigner).then((signed) =>
          editChannelMessage(channelId, messageId, signed, options.discordBotToken).then(
            () => undefined,
          ),
        ),
      resolveFooterText: (guildId) => brandingResolver.resolveFooterText(guildId),
      publicUrl: options.publicUrl,
      turnstileSiteKey: options.turnstileSiteKey,
      turnstileSecretKey: options.turnstileSecretKey,
      platformLinkStore: options.stores.platformLink,
      steamLinkAvailable: options.steamLinkAvailable,
      createSteamLinkState: async (guildId, userId) => {
        const state = crypto.randomUUID();
        await options.stores.platformLink.createPendingPlatformLink({
          state,
          guildId,
          userId,
          platform: "steam",
          createdAtMs: Date.now(),
        });
        return state;
      },
      productAnalytics: options.productAnalytics,
      configurationRevisions: options.stores.configurationRevisions,
    }),
    managedMessageService: new ManagedMessageService({
      store: options.stores.managedMessages,
      guildEntitlements: options.stores.guildEntitlements,
      guildAuditLog: options.stores.guildAuditLog,
      discordBotToken: options.discordBotToken,
      guildResources: {
        async read(guildId) {
          const resources = await getCachedGuildTicketResources(
            guildId,
            options.discordBotToken,
            false,
          );
          return {
            textChannelIds: resources.channels
              .filter((channel) => channel.type === 0)
              .map((channel) => channel.id),
            roleIds: resources.roles.map((role) => role.id),
          };
        },
      },
      operationalIncidents: operationalIncidentService,
      managedMedia: options.publicManagedMedia,
    }),
    managedMediaService: new ManagedMediaService(options.publicManagedMedia),
    ...(options.stores.messageTemplates
      ? {
          messageTemplateService: new MessageTemplateService({
            store: options.stores.messageTemplates,
            guildEntitlements: options.stores.guildEntitlements,
            guildAuditLog: options.stores.guildAuditLog,
            discordBotToken: options.discordBotToken,
          }),
        }
      : {}),
  };
}

const BAN_CASE_NEW_TAG_NAME = "NEW";
const BAN_CASE_COMPLETED_TAG_NAME = "COMPLETED";

/**
 * Resolves (creating if missing) the bot-owned NEW / COMPLETED forum tags for a
 * Ban Case Forum. Tags are owned and maintained by the bot per the lifecycle
 * rule; this is best-effort and returns nulls on failure so case creation can
 * proceed without tags.
 */
async function resolveBanCaseForumTags(
  _guildId: string,
  forumChannelId: string,
  discordBotToken: string,
): Promise<ForumTagIds> {
  const channels = await import("../discord/channels");
  try {
    const tags = await channels.ensureForumTags(
      forumChannelId,
      [BAN_CASE_NEW_TAG_NAME, BAN_CASE_COMPLETED_TAG_NAME],
      discordBotToken,
    );
    const newTag = tags.find((tag) => tag.name === BAN_CASE_NEW_TAG_NAME);
    const completedTag = tags.find((tag) => tag.name === BAN_CASE_COMPLETED_TAG_NAME);
    return {
      new: newTag?.id ?? null,
      completed: completedTag?.id ?? null,
    };
  } catch {
    return { new: null, completed: null };
  }
}
