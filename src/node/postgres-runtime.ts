import { createGatewayCommerceLifecycle } from "../runtime/gateway-commerce-lifecycle";
import { PostgresPaidRoleStore } from "../runtime/postgres/postgres-commerce-paid-role-store";
import { createPostgresGuildPlanProjectionStore } from "../runtime/postgres/postgres-guild-plan-projection-store";
import { createEffectiveGuildPlanStore } from "../runtime/effective-guild-plan";
import { createPostgresGatewayReactionStore } from "../runtime/postgres/postgres-gateway-reaction-store";
import { createPostgresGatewayEventOperationStore } from "../runtime/postgres/postgres-gateway-event-operation-store";
import { createPostgresWhiteLabelBotStore } from "../runtime/postgres/postgres-white-label-bot-store";
import { createPostgresServerLevelStore } from "../runtime/postgres/postgres-server-level-store";
import { createPostgresMentionProtectionStore } from "../runtime/postgres/postgres-mention-protection-store";
import { createPostgresTicketStore } from "../runtime/postgres/postgres-ticket-store";
import { createPostgresConfigurationRevisionStore } from "../runtime/postgres/postgres-configuration-revision-store";

import { createPostgresMarketplaceStore } from "../runtime/postgres/postgres-marketplace-store";
import { createPostgresWebhookProxyStore } from "../runtime/postgres/postgres-webhook-proxy-store";
import { createPostgresManagedMessageStore } from "../runtime/postgres/postgres-managed-message-store";
import { createPostgresEventStore } from "../runtime/postgres/postgres-event-store";
import { createPostgresOperationalIncidentStore } from "../runtime/postgres/postgres-operational-incident-store";
import { createPostgresAdminFeedbackStore } from "../runtime/postgres/postgres-admin-feedback-store";
import { createPostgresBanCaseStore } from "../runtime/postgres/postgres-ban-case-store";
import { createPostgresClanStore } from "../runtime/postgres/postgres-clan-store";
import { createPostgresFeatureSetupStore } from "../runtime/postgres/postgres-feature-setup-store";
import { createPostgresGuildAuditLogStore } from "../runtime/postgres/postgres-guild-audit-log-store";
import { createPostgresLfgStore } from "../runtime/postgres/postgres-lfg-store";
import { createPostgresMemberVerificationStore } from "../runtime/postgres/postgres-member-verification-store";
import { createPostgresMessageTemplateStore } from "../runtime/postgres/postgres-message-template-store";
import { createPostgresOneTimeTokenStore } from "../runtime/postgres/postgres-one-time-token-store";
import { createPostgresPlayerCountStore } from "../runtime/postgres/postgres-player-count-store";
import { createPostgresSuggestionStore } from "../runtime/postgres/postgres-suggestion-store";
import { createPostgresTimedRoleStore } from "../runtime/postgres/postgres-timed-role-store";
import { createPostgresBotDefenseStore } from "../runtime/postgres/postgres-bot-defense-store";
import { createPostgresImageRulesStore } from "../runtime/postgres/postgres-image-rules-store";
import type { QueueProducer } from "../runtime/queue-types";

import type { Env } from "../env";
import {
  createEnvironmentProductAnalytics,
  withGuildAnalyticsPreference,
  withProductAnalyticsWaitUntil,
} from "../product-analytics";

import { createPostgresWebhookCredentialStore } from "../security/webhook-credentials/postgres-store";

import { SteamBanLookupService } from "../services/steam-ban-lookup-service";
import { createRuntimeApp } from "../runtime/app";
import { createCommunityToolsRuntime } from "../community-tools/runtime";
import { createPostgresReputationStore } from "../reputation/store";
import { createReputationRuntime } from "../reputation/runtime";
import { createPostgresBanAppealStore } from "../moderation-appeals/store";
import { createBanAppealRuntime } from "../moderation-appeals/runtime";
import { createNodeApplicationContext, type NodeSelectedRuntimes } from "./application-context";
import type { RuntimeAppContext } from "../runtime/app-context";
import type { ApplicationServices } from "../runtime/app-types";
import type { GuildR2QuotaStore } from "../runtime/contracts";
import type { GatewayEventEnvelope, GatewayEventStores } from "../runtime/gateway-events/contracts";
import type { QueueDeliveryOutcome } from "../runtime/queue-delivery";
import type { GatewayEventDependencies } from "../runtime/gateway-events/capabilities";
import { deliverGatewayEvent } from "../runtime/gateway-event-queue-consumer";
import {
  findGuildIdInValue,
  GuildServicePolicy,
  isGatewayGuildLifecycleEvent,
} from "../runtime/guild-service-policy";
import type { ObjectStore } from "../runtime/object-store";
import {
  createPortableEvidenceVaultBlobStore,
  createPortablePublicManagedMediaStore,
  createPortableTicketTranscriptBlobStore,
} from "../runtime/portable-blob-stores";
import { deliverR2Quota } from "../runtime/r2-quota-queue-consumer";
import { deliverSteamBanLookup } from "../runtime/steam-ban-lookup-queue-consumer";
import { deliverTicketRecovery } from "../runtime/ticket-recovery-queue-consumer";
import { deliverServerLevel, maintainServerLevels } from "../runtime/server-level-queue-consumer";
import { composeApplicationServices } from "../runtime/service-composition";
import { deliverWebhookProxyDelivery } from "../runtime/webhook-proxy-delivery-queue-consumer";
import { deliverBillingSync } from "../runtime/billing/postgres-runtime";
import { deliverBillingDelivery } from "../runtime/billing/postgres-delivery-runtime";
import { deliverCommerceSync } from "../runtime/commerce/postgres-runtime";
import { deliverCommerceRole } from "../runtime/commerce/postgres-paid-role-runtime";
import { createPostgresEvidenceVaultStore } from "../runtime/postgres/postgres-evidence-vault-store";
import { createPostgresReactionRoleStore } from "../runtime/postgres/postgres-reaction-role-store";
import { createPostgresPlatformLinkStore } from "../runtime/postgres/postgres-platform-link-store";
import { createPostgresAppConfigStore } from "../runtime/postgres/postgres-app-config-store";
import { createPostgresBlocklistStore } from "../runtime/postgres/postgres-blocklist-store";
import {
  createPostgresDatabaseCapabilityFromEnvironment,
  type PostgresDatabaseCapability,
} from "../runtime/postgres/postgres-capability";

import { createPostgresGatewayStateStore } from "../runtime/postgres/postgres-gateway-store";
import { createPostgresGuildEntitlementStore } from "../runtime/postgres/postgres-guild-entitlement-store";
import { createPostgresGuildObjectStore } from "../runtime/postgres/postgres-guild-object-store";
import { createPostgresGuildRbacStore } from "../runtime/postgres/postgres-guild-rbac-store";
import { createPostgresGuildServiceSuspensionStore } from "../runtime/postgres/postgres-guild-service-suspension-store";
import {
  createPostgresJobQueue,
  POSTGRES_JOB_RETENTION_MS,
  type PortableQueueName,
} from "../runtime/postgres/postgres-job-queue";
import {
  createPostgresJobWorker,
  type PostgresJobHandler,
} from "../runtime/postgres/postgres-job-worker";
import { createPostgresKnownGuildStore } from "../runtime/postgres/postgres-known-guild-store";
import { createPostgresLeaseStore } from "../runtime/postgres/postgres-lease-store";
import { initializePostgresSchema } from "../runtime/postgres/postgres-schema";

import { createPostgresProductAnalyticsPreferenceStore } from "../runtime/postgres/postgres-product-analytics-preference-store";
import { createPostgresQueueBinding } from "../runtime/postgres/postgres-queue-binding";
import { createPostgresReactionLimitStore } from "../runtime/postgres/postgres-reaction-limit-store";
import { createPostgresScheduler } from "../runtime/postgres/postgres-scheduler";
import { createPostgresSteamBanLookupStore } from "../runtime/postgres/postgres-steam-ban-lookup-store";
import { createPostgresUserPreferencesStore } from "../runtime/postgres/postgres-user-preferences-store";
import { createPostgresWebhookIngressGuard } from "../runtime/postgres/postgres-webhook-ingress-guard";

import { createAzureBlobObjectStoreFromEnvironment } from "./azure-blob-object-store";
import type { CreateNodeRuntimeContext, ManagedNodeComponent, NodeRuntime } from "./host";
import { createInMemoryWebhookIngressGuard } from "./in-memory-webhook-ingress-guard";
import { createLayeredWebhookIngressGuard } from "./layered-webhook-ingress-guard";
import { createMemoryJsonCache } from "./memory-json-cache";
import { reconcilePortableObjectsPage } from "./portable-object-reconciliation";
import { createPostgresGatewaySupervisor } from "./postgres-gateway-supervisor";
import { parseHafRole } from "./runtime-role";
import { createS3ObjectStoreFromEnvironment } from "./s3-object-store";
import { readSelfHostedSite } from "../runtime/self-hosted-site";

export interface PostgresNodeRuntimeOptions {
  environment: Record<string, string | undefined>;
  lifecycle: CreateNodeRuntimeContext;
  objects?: ObjectStore | null;
  discordE2eActors?: Env["discordE2eActors"];
}

export async function createPostgresNodeRuntime(
  options: PostgresNodeRuntimeOptions,
): Promise<NodeRuntime> {
  const environment = options.environment;
  readSelfHostedSite(environment);
  const database = createPostgresDatabaseCapabilityFromEnvironment(environment);
  try {
    await initializePostgresSchema(database);

    const maintenanceMode = readBoolean(environment, "HAF_MAINTENANCE_MODE", false);
    const objectStore =
      options.objects === undefined ? createObjectStore(environment) : options.objects;
    const jobs = createPostgresJobQueue(database);
    const queueBindings = createQueueBindings(database, jobs);
    const env = {
      ...createNodeEnvironment(environment, queueBindings),
      discordE2eActors: options.discordE2eActors,
    };
    const waitUntil = options.lifecycle.waitUntil;
    const context = createNodeContext({
      environment,
      env,
      database,
      objects: objectStore,
    });
    // One application graph serves HTTP, jobs, and scheduled maintenance in
    // every mode. In maintenance mode the Node host's read-only guard fences
    // mutations (see src/node/host.ts, driven by HAF_MAINTENANCE_MODE in
    // start.ts), so no second read-only RuntimeApp/ServiceFactory graph is
    // composed here. App-level product analytics is still omitted for the
    // HTTP app below, matching the previous maintenance HTTP behavior.
    const objects = context.objects;
    const gatewayEnabled = readBoolean(environment, "HAF_GATEWAY_ENABLED", false);
    const jobsEnabled = readBoolean(environment, "HAF_JOBS_ENABLED", false);
    const schedulerEnabled = readBoolean(environment, "HAF_SCHEDULER_ENABLED", false);
    const leases = createPostgresLeaseStore(database);
    const gatewayDependencies = createGatewayDependencies({
      context: context.app,
      database,
      paidRoles: context.selected.paidRoles,
    });
    // In single-process (HAF_ROLE=all) mode the gateway and job worker share
    // this process, so handled events are delivered directly instead of
    // round-tripping through the jobs table. Split-role deployments keep the
    // durable queue path, as does an explicit HAF_GATEWAY_DIRECT_DISPATCH=false.
    // The gateway-events job handler below stays registered either way so any
    // queued (legacy or fallback) jobs still drain.
    const directGatewayDispatch =
      parseHafRole(environment.HAF_ROLE) === "all" &&
      readBoolean(environment, "HAF_GATEWAY_DIRECT_DISPATCH", true);
    const gatewayServicePolicy = new GuildServicePolicy(context.app.stores.guildServiceSuspensions);
    const deliverDirectGatewayEvent = async (
      envelope: GatewayEventEnvelope,
    ): Promise<QueueDeliveryOutcome> => {
      if (
        (await gatewayServicePolicy.isGuildSuspended(findGuildIdInValue(envelope))) &&
        !isGatewayGuildLifecycleEvent(envelope)
      ) {
        return { status: "terminal", reasonCode: "guild_suspended" };
      }
      return deliverGatewayEvent(
        envelope,
        {
          jobId: envelope.eventKey,
          queueName: "gateway-events",
          attempts: 1,
          maxAttempts: 4,
        },
        env,
        console,
        gatewayDependencies,
      );
    };
    const gatewayState = createPostgresGatewayStateStore(
      database,
      jobs,
      directGatewayDispatch
        ? {
            dispatchEnvelopeDirectly: createDirectGatewayEventDispatcher({
              waitUntil,
              deliver: deliverDirectGatewayEvent,
              enqueueFallback: async (envelope, outcome) => {
                await jobs.enqueue({
                  queueName: "gateway-events",
                  dedupeKey: envelope.eventKey,
                  payload: envelope,
                  maxAttempts: 4,
                  availableAt: new Date(
                    Date.now() +
                      (outcome.status === "retry" ? (outcome.delaySeconds ?? 0) * 1_000 : 0),
                  ),
                });
              },
              onError: (error, envelope) =>
                reportComponentError("gateway-direct-dispatch")(error, {
                  eventKey: envelope.eventKey,
                  type: envelope.type,
                }),
            }),
          }
        : {},
    );
    const gateway = gatewayEnabled
      ? createPostgresGatewaySupervisor({
          store: gatewayState,
          leases,
          listIdentities: () => listGatewayIdentities(env, context.app.stores.whiteLabelBots),
          leaseMs: readPositiveInteger(environment, "HAF_GATEWAY_LEASE_MS", 30_000),
          tickIntervalMs: readPositiveInteger(environment, "HAF_GATEWAY_TICK_MS", 5_000),
          identityRefreshMs: readPositiveInteger(
            environment,
            "HAF_GATEWAY_IDENTITY_REFRESH_MS",
            60_000,
          ),
          onError: reportComponentError("gateway"),
        })
      : createDisabledComponent("gateway");

    const gatewayController = {
      start: () => gateway.start(),
      status: () => Promise.resolve(gateway.status?.() ?? { configured: true }),
    };
    const productAnalytics = withProductAnalyticsWaitUntil(
      context.productAnalytics,
      options.lifecycle.waitUntil,
    );
    const writableServices = composeApplicationServices({
      ...context.app,
      gateway: gatewayController,
      waitUntil,
      productAnalytics,
    });
    const sweepServerLevels = () =>
      maintainServerLevels(env, context.app, {
        processor: writableServices.serverLevelProcessor!,
      });
    const runtimeApp = createRuntimeApp({
      ...context.app,
      services: writableServices,
      gateway: gatewayController,
      environment: env.STAGING_MODE === "true" ? "staging" : "production",
      ...(maintenanceMode ? {} : { productAnalytics }),
      waitUntil,
      sweepServerLevels,
    });
    const jobWorker = jobsEnabled
      ? createPostgresJobWorker({
          queue: jobs,
          handlers: createJobHandlers({
            env,
            context: context.app,
            services: writableServices,
            selected: context.selected,
            gatewayDependencies,
            database,
            guildObjects: context.guildObjects,
          }),
          batchSize: readPositiveInteger(environment, "HAF_JOB_BATCH_SIZE", 10),
          leaseMs: readPositiveInteger(environment, "HAF_JOB_LEASE_MS", 30_000),
          pollIntervalMs: readPositiveInteger(environment, "HAF_JOB_POLL_MS", 1_000),
          onError: reportComponentError("jobs"),
        })
      : createDisabledComponent("jobs");
    const durableGuard = createPostgresWebhookIngressGuard(database);
    const scheduler = schedulerEnabled
      ? createPostgresScheduler({
          database,
          leaseMs: readPositiveInteger(environment, "HAF_SCHEDULER_LEASE_MS", 60_000),
          pollIntervalMs: readPositiveInteger(environment, "HAF_SCHEDULER_POLL_MS", 5_000),
          tasks: [
            ...(context.app.communityTools
              ? [
                  {
                    name: "community-automation",
                    intervalMs: 60_000,
                    run: ({ signal }: { signal: AbortSignal }) =>
                      context.app.communityTools!.sweep(signal),
                  },
                ]
              : []),
            ...(context.app.sweepReputationRewards
              ? [
                  {
                    name: "reputation-rewards",
                    intervalMs: 60_000,
                    run: async () => {
                      await context.app.sweepReputationRewards!();
                    },
                  },
                ]
              : []),
            {
              name: "application-maintenance",
              intervalMs: readPositiveInteger(
                environment,
                "HAF_MAINTENANCE_INTERVAL_MS",
                5 * 60_000,
              ),
              run: () => runtimeApp.refreshPlayerCount(),
            },
            {
              name: "webhook-guard-maintenance",
              intervalMs: 5 * 60_000,
              run: () => durableGuard.pruneExpired().then(() => undefined),
            },
            {
              name: "gateway-cache-maintenance",
              intervalMs: 60 * 60_000,
              run: () => gatewayState.cleanupMessageAuditContext().then(() => undefined),
            },
            {
              name: "job-retention",
              intervalMs: 60 * 60_000,
              run: () =>
                jobs
                  .purgeFinishedBefore(new Date(Date.now() - POSTGRES_JOB_RETENTION_MS))
                  .then(() => undefined),
            },
            ...(objects
              ? [
                  {
                    name: "object-reconciliation",
                    intervalMs: 5 * 60_000,
                    run: () =>
                      reconcilePortableObjectsPage({
                        database,
                        objects,
                        guildObjects: context.guildObjects,
                        bucketId: context.objectStoreKind,
                        pageSize: 1_000,
                      }).then(() => undefined),
                  },
                ]
              : []),
          ],
          onError: reportComponentError("scheduler"),
        })
      : createDisabledComponent("scheduler");

    return {
      fetch: runtimeApp.fetch,
      components: { gateway, jobs: jobWorker, scheduler },
      async isReady() {
        return database.isReady();
      },
      async status() {
        return {
          persistence: "postgres",
          revision: environment.HAF_IMAGE_REVISION ?? environment.GITHUB_SHA ?? "portable-node",
          ...(env.discordE2eActors ? { discordE2eGuildId: env.discordE2eActors.guildId } : {}),
          objectStore: context.objectStoreKind,
          httpPersistence: maintenanceMode ? "read-only" : "read-write",
          activation: {
            gateway: gatewayEnabled,
            jobs: jobsEnabled,
            scheduler: schedulerEnabled,
            maintenance: maintenanceMode,
          },
          queues: await jobs.stats(),
        };
      },
      async close() {
        await database.close();
      },
    };
  } catch (error) {
    await database.close().catch(() => undefined);
    throw error;
  }
}

function createQueueBindings(
  database: PostgresDatabaseCapability,
  jobs: ReturnType<typeof createPostgresJobQueue>,
): Record<PortableQueueName, QueueProducer<unknown>> {
  const names: PortableQueueName[] = [
    "r2-quota",
    "gateway-events",
    "webhook-proxy-deliveries",
    "steam-ban-lookups",
    "billing-sync",
    "billing-delivery",
    "commerce-sync",
    "commerce-roles",
    "ticket-recovery",
    "server-levels",
  ];
  return Object.fromEntries(
    names.map((queueName) => [
      queueName,
      createPostgresQueueBinding({ database, jobs, queueName }),
    ]),
  ) as Record<PortableQueueName, QueueProducer<unknown>>;
}

function createNodeEnvironment(
  environment: Record<string, string | undefined>,
  queues: Record<PortableQueueName, QueueProducer<unknown>>,
): Env {
  const stagingMode =
    environment.STAGING_MODE ?? (environment.NODE_ENV === "production" ? "false" : "true");
  return {
    ...environment,
    discordE2eActors: undefined,
    STAGING_MODE: stagingMode,
    DISCORD_APPLICATION_ID:
      normalizeString(environment.DISCORD_APPLICATION_ID) ??
      normalizeString(environment.DISCORD_OAUTH_CLIENT_ID),
    DISCORD_BOT_TOKEN: requireString(environment, "DISCORD_BOT_TOKEN"),
    BOT_USER_ID: requireString(environment, "BOT_USER_ID"),
    DISCORD_PUBLIC_KEY: requireString(environment, "DISCORD_PUBLIC_KEY"),
    GATEWAY_EVENT_QUEUE: queues["gateway-events"],
    R2_QUOTA_QUEUE: queues["r2-quota"],
    WEBHOOK_PROXY_DELIVERY_QUEUE: queues["webhook-proxy-deliveries"],
    STEAM_BAN_LOOKUP_QUEUE: queues["steam-ban-lookups"],
    BILLING_SYNC_QUEUE: queues["billing-sync"],
    BILLING_DELIVERY_QUEUE: queues["billing-delivery"],
    COMMERCE_SYNC_QUEUE: queues["commerce-sync"],
    COMMERCE_ROLE_QUEUE: queues["commerce-roles"],
    TICKET_RECOVERY_QUEUE: queues["ticket-recovery"],
    SERVER_LEVELS_QUEUE: queues["server-levels"],
    discordCache: createMemoryJsonCache<string>(),
    releaseVersion: environment.HAF_RELEASE_VERSION ?? "development",
  } as Env;
}

function createNodeContext(input: {
  environment: Record<string, string | undefined>;
  env: Env;
  database: PostgresDatabaseCapability;
  objects: ObjectStore | null;
}): {
  app: RuntimeAppContext;
  selected: NodeSelectedRuntimes;
  guildObjects: GuildR2QuotaStore;
  objects: ObjectStore | null;
  objectStoreKind: string;
  productAnalytics: ReturnType<typeof createEnvironmentProductAnalytics>;
} {
  const baseEnv = input.env;
  const guildObjects = createPostgresGuildObjectStore(input.database);
  const guildEntitlements = createPostgresGuildEntitlementStore(
    input.database,
    input.environment.HAF_DEPLOYMENT_MODE,
  );
  const productAnalyticsPreferences = createPostgresProductAnalyticsPreferenceStore(input.database);
  const reactionLimits = createPostgresReactionLimitStore(input.database);
  const stores = {
    effectiveGuildPlans: createEffectiveGuildPlanStore({
      projections: createPostgresGuildPlanProjectionStore(input.database),
    }),
    whiteLabelBots: createPostgresWhiteLabelBotStore(input.database),
    serverLevels: createPostgresServerLevelStore(input.database),
    mentionProtection: createPostgresMentionProtectionStore(input.database),
    tickets: createPostgresTicketStore(input.database),
    configurationRevisions: createPostgresConfigurationRevisionStore(input.database),
    marketplace: createPostgresMarketplaceStore(input.database),
    webhookProxy: createPostgresWebhookProxyStore(input.database),
    managedMessages: createPostgresManagedMessageStore(input.database),
    events: createPostgresEventStore(input.database),
    operationalIncidents: createPostgresOperationalIncidentStore(input.database),
    adminFeedback: createPostgresAdminFeedbackStore(input.database),
    banCases: createPostgresBanCaseStore(input.database),
    clans: createPostgresClanStore(input.database),
    featureSetup: createPostgresFeatureSetupStore(input.database),
    guildAuditLog: createPostgresGuildAuditLogStore(input.database),
    lfg: createPostgresLfgStore(input.database),
    memberVerification: createPostgresMemberVerificationStore(input.database),
    messageTemplates: createPostgresMessageTemplateStore(input.database),
    oneTimeTokens: createPostgresOneTimeTokenStore(input.database),
    playerCount: createPostgresPlayerCountStore(input.database),
    suggestions: createPostgresSuggestionStore(input.database),
    timedRoles: createPostgresTimedRoleStore(input.database),
    botDefense: createPostgresBotDefenseStore(input.database),
    imageRules: createPostgresImageRulesStore(input.database),
    reactionRoles: createPostgresReactionRoleStore(input.database, {
      guildId: normalizeString(input.environment.HAF_ADMIN_GUILD_ID),
      roleIds: [input.environment.HAF_ADMIN_ROLE_ID, input.environment.BILLING_SUPPORT_ROLE_ID],
    }),
    evidenceVault: createPostgresEvidenceVaultStore(input.database),
    platformLink: createPostgresPlatformLinkStore(input.database),
    appConfig: createPostgresAppConfigStore(input.database),
    blocklist: createPostgresBlocklistStore(input.database, input.env.BOT_USER_ID),
    guildRbac: createPostgresGuildRbacStore(input.database),
    guildEntitlements,
    guildR2Objects: guildObjects,
    reactionLimits,
    knownGuilds: createPostgresKnownGuildStore(input.database),
    userPreferences: createPostgresUserPreferencesStore(input.database),
    guildServiceSuspensions: createPostgresGuildServiceSuspensionStore(input.database),
    productAnalyticsPreferences,
  };
  const webhookIngressGuard = createLayeredWebhookIngressGuard({
    process: createInMemoryWebhookIngressGuard(),
    durable: createPostgresWebhookIngressGuard(input.database),
  });
  const { app, selected } = createNodeApplicationContext(
    baseEnv,
    input.database,
    stores,
    webhookIngressGuard,
  );
  const resolveCommunityBot = app.resolveGuildBotIdentity;
  app.communityTools = createCommunityToolsRuntime({
    environment: input.environment,
    database: input.database,
    stores: app.stores,
    resolveGuildBotIdentity: resolveCommunityBot,
    twitchClientId: input.environment.TWITCH_CLIENT_ID,
    twitchClientSecret: input.environment.TWITCH_CLIENT_SECRET,
    wardogsGold: app.wardogsCommunity?.data,
  });
  const reputationStore = createPostgresReputationStore(input.database);
  app.banAppealServiceForGuild = createBanAppealRuntime({
    store: createPostgresBanAppealStore(input.database),
    resolveGuildBotIdentity: resolveCommunityBot,
    isSuspended: (guildId) =>
      new GuildServicePolicy(app.stores.guildServiceSuspensions).isGuildSuspended(guildId),
  }).serviceForGuild;
  if (app.stores.reactionRoles) {
    const rolePolicy = app.stores.reactionRoles;
    const readRestrictedRoleIds = rolePolicy.readRestrictedRoleIds.bind(rolePolicy);
    rolePolicy.readRestrictedRoleIds = async (guildId, options) => {
      const restricted = await readRestrictedRoleIds(guildId, options);
      const { config } = await app.communityTools!.read(guildId, "moderation");
      if ("moderatorRoleIds" in config)
        for (const roleId of config.moderatorRoleIds) restricted.add(roleId);
      if (!options?.excludeReputationRewards)
        for (const reward of (await reputationStore.getConfig(guildId)).rewards)
          restricted.add(reward.roleId);
      return restricted;
    };
    const reputation = createReputationRuntime({
      store: reputationStore,
      resolveGuildBotIdentity: resolveCommunityBot,
      rolePolicy,
      isSuspended: (guildId) =>
        new GuildServicePolicy(app.stores.guildServiceSuspensions).isGuildSuspended(guildId),
    });
    app.reputationServiceForGuild = reputation.serviceForGuild;
    app.sweepReputationRewards = reputation.processRewards;
  }

  if (input.objects) {
    const blobOptions = { objects: input.objects, guildEntitlements, guildObjects };
    app.ticketTranscriptBlobs = createPortableTicketTranscriptBlobStore(blobOptions);
    app.evidenceVaultBlobs = createPortableEvidenceVaultBlobStore(blobOptions);
    app.publicManagedMedia = createPortablePublicManagedMediaStore(blobOptions);
  } else {
    app.ticketTranscriptBlobs = undefined;
    app.evidenceVaultBlobs = undefined;
    app.publicManagedMedia = undefined;
  }
  const productAnalytics = withGuildAnalyticsPreference(
    createEnvironmentProductAnalytics(input.env),
    (guildId) => productAnalyticsPreferences.readEnabled(guildId),
  );
  return {
    app,
    selected,
    guildObjects,
    objects: input.objects,
    objectStoreKind: objectStoreKind(input.environment, input.objects),
    productAnalytics,
  };
}

function createJobHandlers(input: {
  env: Env;
  context: RuntimeAppContext;
  services: ApplicationServices;
  selected: NodeSelectedRuntimes;
  gatewayDependencies: GatewayEventDependencies;
  database: PostgresDatabaseCapability;
  guildObjects: GuildR2QuotaStore;
}): Partial<Record<PortableQueueName, PostgresJobHandler>> {
  const services = input.services;
  const recheckIntervalMs = readOptionalPositiveInteger(
    input.env.STEAM_BAN_LOOKUP_RECHECK_INTERVAL_MS,
  );
  const steam = new SteamBanLookupService({
    steamWebApiKey: input.env.STEAM_WEB_API_KEY,
    store: createPostgresSteamBanLookupStore(
      input.database,
      recheckIntervalMs ? { ttlSeconds: Math.ceil(recheckIntervalMs / 1_000) } : {},
    ),
    ...(recheckIntervalMs ? { recheckIntervalMs } : {}),
  });
  const billingSync = input.selected.billing;
  const billingDelivery = input.selected.billingDelivery;
  const commerceSync = input.selected.commerce;
  const commerceRoles = input.selected.paidRoles;
  const serverLevelProcessor = services.serverLevelProcessor;
  const policy = new GuildServicePolicy(input.context.stores.guildServiceSuspensions);
  const protectedHandler =
    (
      handler: PostgresJobHandler,
      allowSuspendedMessage?: (payload: unknown) => boolean,
    ): PostgresJobHandler =>
    async (payload, context) => {
      if (
        (await policy.isGuildSuspended(findGuildIdInValue(payload))) &&
        !allowSuspendedMessage?.(payload)
      ) {
        return { status: "terminal", reasonCode: "guild_suspended" };
      }
      return handler(payload, context);
    };

  return {
    "r2-quota": protectedHandler((payload, metadata) =>
      deliverR2Quota(payload, metadata, input.guildObjects),
    ),
    "gateway-events": protectedHandler(
      (payload, metadata) =>
        deliverGatewayEvent(payload, metadata, input.env, console, input.gatewayDependencies),
      isGatewayGuildLifecycleEvent,
    ),
    "webhook-proxy-deliveries": protectedHandler((payload, metadata) =>
      deliverWebhookProxyDelivery(payload, metadata, services.webhookProxyService),
    ),
    "steam-ban-lookups": protectedHandler((payload, metadata) =>
      deliverSteamBanLookup(
        payload,
        metadata,
        steam,
        console,
        input.context.webhookCredentialService,
      ),
    ),
    "billing-sync": billingSync
      ? (payload, metadata) => deliverBillingSync(payload, metadata, billingSync)
      : missingRuntimeHandler("Billing sync Queue is not fully configured."),
    "billing-delivery": billingDelivery
      ? (payload, metadata) => deliverBillingDelivery(payload, metadata, billingDelivery)
      : missingRuntimeHandler("Billing delivery Queue is not fully configured."),
    "commerce-sync": commerceSync
      ? (payload, metadata) => deliverCommerceSync(payload, metadata, commerceSync)
      : missingRuntimeHandler("Commerce sync Queue is not fully configured."),
    "commerce-roles": commerceRoles
      ? (payload, metadata) => deliverCommerceRole(payload, metadata, commerceRoles)
      : missingRuntimeHandler("Commerce role Queue is not fully configured."),
    "ticket-recovery": (payload, metadata) =>
      deliverTicketRecovery(
        payload,
        metadata,
        services.ticketLifecycle,
        services.ticketPanelService,
        input.env.DISCORD_BOT_TOKEN,
      ),
    "server-levels": protectedHandler((payload, metadata) =>
      deliverServerLevel(payload, metadata, {
        serverLevels: input.context.stores.serverLevels,
        // The maintenance processor selected by composition; the same instance
        // serves Platform Link reconciliation and scheduled processing.
        processor: serverLevelProcessor!,
        now: Date.now,
      }),
    ),
  };
}

function missingRuntimeHandler(message: string): PostgresJobHandler {
  return async () => {
    throw new Error(message);
  };
}

async function listGatewayIdentities(
  env: Env,
  whiteLabelBots: RuntimeAppContext["stores"]["whiteLabelBots"],
) {
  const identities = [
    {
      identityId: "standard",
      botUserId: env.BOT_USER_ID,
      token: env.DISCORD_BOT_TOKEN,
    },
  ];
  for (const bot of await whiteLabelBots.listActiveWhiteLabelBots()) {
    identities.push({
      identityId: `white-label:${bot.guildId}`,
      botUserId: bot.botUserId,
      token: resolveSecretReference(env, bot.tokenSecretRef),
    });
  }
  return identities;
}

function resolveSecretReference(env: Env, secretReference: string): string {
  const binding = secretReference.startsWith("secrets-store:")
    ? secretReference.split(":").at(-1)
    : secretReference;
  const value = binding ? env[binding] : undefined;
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Gateway credential binding ${binding ?? "invalid"} is not configured.`);
  }
  return value;
}

function createObjectStore(environment: Record<string, string | undefined>): ObjectStore | null {
  const azureConfigured = Boolean(
    normalizeString(environment.AZURE_STORAGE_ACCOUNT_URL) ||
    normalizeString(environment.AZURE_STORAGE_CONNECTION_STRING),
  );
  const s3Configured = Boolean(normalizeString(environment.S3_BUCKET_NAME));
  if (azureConfigured && s3Configured) {
    throw new Error("Configure either Azure Blob or S3 object storage, not both.");
  }
  if (azureConfigured) return createAzureBlobObjectStoreFromEnvironment(environment);
  if (s3Configured) return createS3ObjectStoreFromEnvironment(environment);
  if (
    environment.NODE_ENV === "production" &&
    !readBoolean(environment, "HAF_ALLOW_OBJECT_STORAGE_DISABLED", false)
  ) {
    throw new Error(
      "Production requires Azure Blob or S3 object storage; explicitly set HAF_ALLOW_OBJECT_STORAGE_DISABLED=true only for a deliberate degraded deployment.",
    );
  }
  return null;
}

function objectStoreKind(
  environment: Record<string, string | undefined>,
  objects: ObjectStore | null,
): string {
  if (!objects) return "disabled";
  return normalizeString(environment.AZURE_STORAGE_ACCOUNT_URL) ||
    normalizeString(environment.AZURE_STORAGE_CONNECTION_STRING)
    ? "azure-blob"
    : normalizeString(environment.S3_BUCKET_NAME)
      ? "s3"
      : "injected";
}

function createDisabledComponent(name: string): ManagedNodeComponent {
  let running = false;
  return {
    async start() {
      running = true;
    },
    async stop() {
      running = false;
    },
    isReady: () => running,
    status: () => ({ configured: false, name, running }),
  };
}

function reportComponentError(component: string) {
  return (error: unknown, context: Record<string, unknown>) => {
    console.error({
      event: "haf.node.component_error",
      component,
      context,
      error: error instanceof Error ? error.message : String(error),
    });
  };
}

function readBoolean(
  environment: Record<string, string | undefined>,
  name: string,
  fallback: boolean,
): boolean {
  const value = normalizeString(environment[name]);
  if (value === undefined) return fallback;
  if (["true", "1", "yes"].includes(value.toLowerCase())) return true;
  if (["false", "0", "no"].includes(value.toLowerCase())) return false;
  throw new Error(`${name} must be true or false.`);
}

function readPositiveInteger(
  environment: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const value = normalizeString(environment[name]);
  if (value === undefined) return fallback;
  const parsed = readOptionalPositiveInteger(value);
  if (parsed === undefined) throw new Error(`${name} must be a positive integer.`);
  return parsed;
}

function readOptionalPositiveInteger(value: string | undefined): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function requireString(environment: Record<string, string | undefined>, name: string): string {
  const value = normalizeString(environment[name]);
  if (!value) throw new Error(`${name} is required for the PostgreSQL runtime.`);
  return value;
}

function normalizeString(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}

export const __testing = {
  createNodeContext,
  createNodeEnvironment,
  createQueueBindings,
  createGatewayDependencies,
  createJobHandlers,
  createDirectGatewayEventDispatcher,
};

/**
 * Accepts a gateway envelope for in-process delivery via the host's bounded
 * background-task tracker (`waitUntil`). The returned dispatcher resolves
 * once the tracker accepts the task; delivery continues in the background
 * so gateway message handling (heartbeats, sequencing) is not blocked on
 * handlers. If the tracker throws (capacity reached or draining), the
 * dispatcher rejects *before* delivery starts and the gateway store falls
 * back to enqueueing the event. A retry outcome or an unexpected delivery
 * error is likewise handed to the durable queue by `enqueueFallback`, so
 * transient failures keep the previous at-least-once behaviour without
 * queueing every successful event.
 */
function createDirectGatewayEventDispatcher(input: {
  waitUntil(task: Promise<unknown>): void;
  deliver(envelope: GatewayEventEnvelope): Promise<QueueDeliveryOutcome>;
  enqueueFallback(envelope: GatewayEventEnvelope, outcome: QueueDeliveryOutcome): Promise<void>;
  onError?: (error: unknown, envelope: GatewayEventEnvelope) => void;
}): (envelope: GatewayEventEnvelope) => Promise<void> {
  async function runDirectDelivery(envelope: GatewayEventEnvelope): Promise<void> {
    let outcome: QueueDeliveryOutcome;
    try {
      outcome = await input.deliver(envelope);
    } catch (error) {
      input.onError?.(error, envelope);
      await input.enqueueFallback(envelope, {
        status: "retry",
        reasonCode: "direct_dispatch_failed",
      });
      return;
    }
    if (outcome.status === "retry") {
      await input.enqueueFallback(envelope, outcome);
    }
  }

  return async (envelope) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const delivery = gate.then(() => runDirectDelivery(envelope));
    // Throws when the tracker is at capacity or draining. The gate is not
    // released then, so delivery never starts untracked; the gateway store
    // catches this rejection and enqueues the envelope durably instead.
    input.waitUntil(delivery);
    release();
  };
}

function createGatewayDependencies(input: {
  context: RuntimeAppContext;
  database: PostgresDatabaseCapability;
  paidRoles: NodeSelectedRuntimes["paidRoles"];
}) {
  const context = input.context;
  const gatewayStores: GatewayEventStores = {
    communityTools: context.communityTools,
    reputationServiceForGuild: context.reputationServiceForGuild,
    audit: context.stores.guildAuditLog,
    blocklist: context.stores.blocklist,
    guildServiceSuspensions: context.stores.guildServiceSuspensions!,
    botDefense: context.stores.botDefense,
    imageRules: context.stores.imageRules,
    entitlement: context.stores.guildEntitlements,
    guildRbac: context.stores.guildRbac,
    knownGuild: context.stores.knownGuilds,
    productAnalyticsPreferences: context.stores.productAnalyticsPreferences!,
    lfg: context.stores.lfg,
    clan: context.stores.clans!,
    managedMessage: context.stores.managedMessages,
    memberVerification: context.stores.memberVerification,
    mentionProtection: context.stores.mentionProtection,
    platformLink: context.stores.platformLink,
    reactionLimit: context.stores.reactionLimits,
    reactionMutations: createPostgresGatewayReactionStore(input.database),
    reactionRole: context.stores.reactionRoles,
    ticket: context.stores.tickets,
    timedRole: context.stores.timedRoles,
    whiteLabel: context.stores.whiteLabelBots,
    suggestion: context.stores.suggestions,
    serverLevel: context.stores.serverLevels!,
    webhookCredential: createPostgresWebhookCredentialStore(input.database),
  };
  // The Gateway Commerce lifecycle uses the SAME selected Paid Role store and
  // provider-action processing as the composed feature services and direct
  // queue delivery. When Commerce is genuinely disabled, Guild cleanup still
  // records deletions through the native Paid Role store.
  const commerceLifecycle = createGatewayCommerceLifecycle(
    input.paidRoles?.store ?? new PostgresPaidRoleStore(input.database),
    input.paidRoles?.processProviderActions,
  );
  return {
    stores: gatewayStores,
    commerceLifecycle,
    operationStore: createPostgresGatewayEventOperationStore(input.database),
  };
}
