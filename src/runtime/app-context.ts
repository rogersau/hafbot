import type { FeatureFlags } from "./features";
import type { RuntimeAppOptions, RuntimeStores } from "./app-types";

/**
 * Stores selected by a composition root (Node or test fixture) before the
 * application services are composed. Every store is required at this stage,
 * plus the composition-root-only stores that are not part of RuntimeStores.
 */
export interface RuntimeContextStores extends Required<RuntimeStores> {
  knownGuilds: import("./contracts").KnownGuildStore;
  effectiveGuildPlans: import("./effective-guild-plan").EffectiveGuildPlanStore;
  guildR2Objects: import("./contracts").GuildR2QuotaStore;
}

/**
 * Composition-root context: the selected stores, credentials, queues and
 * lifecycle inputs from which the single feature-service graph is composed
 * (see composeApplicationServices) and the RuntimeAppOptions are then built.
 *
 * Derived from RuntimeAppOptions so the two shapes cannot drift in parallel:
 * fields supplied by the composition root after this context exists
 * (gateway, services, waitUntil, productAnalytics, guildResources, ...)
 * are omitted, and the fields the root must always supply are tightened to
 * required. The former standalone `banCasesEnabled` and
 * `imageRulesClassifierEnv` fields were never read from this context (the
 * canonical switches are `features.banCases` and the image-rules env parsed
 * at its call sites), so they are not carried here.
 */
export type RuntimeAppContext = Omit<
  RuntimeAppOptions,
  | "services"
  | "gateway"
  | "stores"
  | "features"
  | "resolveGuildBotIdentity"
  | "reportOperationalEvent"
  | "productAnalytics"
  | "guildDiscoveryService"
  | "readCustomerAdminSession"
  | "guildResources"
  | "waitUntil"
  | "publicWebhookSourceCaches"
> & {
  resolveGuildBotIdentity: NonNullable<RuntimeAppOptions["resolveGuildBotIdentity"]>;
  stores: RuntimeContextStores;
  features: FeatureFlags;
};
