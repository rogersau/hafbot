import assert from "node:assert/strict";
import test from "node:test";

import { PostgresBillingGraceStore } from "../src/runtime/postgres/postgres-billing-grace-store";
import { PostgresBillingSupportStore } from "../src/runtime/postgres/postgres-billing-support-store";
import { PostgresBillingSyncStore } from "../src/runtime/postgres/postgres-billing-sync-store";
import { PostgresBillingWebhookStore } from "../src/runtime/postgres/postgres-billing-webhook-store";
import { createPostgresBanCaseStore } from "../src/runtime/postgres/postgres-ban-case-store";
import { PostgresCommerceFinancialOperationsStore } from "../src/runtime/postgres/postgres-commerce-financial-operations-store";
import { createPostgresConfigurationRevisionStore } from "../src/runtime/postgres/postgres-configuration-revision-store";
import { createPostgresFeatureSetupStore } from "../src/runtime/postgres/postgres-feature-setup-store";
import { createPostgresGuildEntitlementStore } from "../src/runtime/postgres/postgres-guild-entitlement-store";
import { createPostgresManagedMessageStore } from "../src/runtime/postgres/postgres-managed-message-store";
import { createPostgresMarketplaceStore } from "../src/runtime/postgres/postgres-marketplace-store";
import { createPostgresMemberVerificationStore } from "../src/runtime/postgres/postgres-member-verification-store";
import { createPostgresMessageTemplateStore } from "../src/runtime/postgres/postgres-message-template-store";
import { createPostgresOneTimeTokenStore } from "../src/runtime/postgres/postgres-one-time-token-store";
import { createPostgresServerLevelCredentialStore } from "../src/runtime/postgres/postgres-server-level-credential-store";
import { createPostgresTicketTranscriptCapabilityStore } from "../src/runtime/postgres/postgres-ticket-transcript-capability-store";
import { createPostgresWhiteLabelBotStore } from "../src/runtime/postgres/postgres-white-label-bot-store";
import { DEFAULT_MARKETPLACE_NOTICE_EMBED } from "../src/marketplace-config";
import type { CommerceFinancialAction } from "../src/commerce/financial-operations";
import { withFreshPostgres } from "./support/postgres";

const postgresOnly = {
  skip: process.env.TEST_POSTGRES_URL ? false : "TEST_POSTGRES_URL is not configured",
};

test(
  "PostgreSQL billing webhook & grace stores enforce dedup, outbox tracking, grace expiry, and terminal failure cases",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const webhooks = new PostgresBillingWebhookStore(database);
      const syncStore = new PostgresBillingSyncStore(database);
      const grace = new PostgresBillingGraceStore(database);
      const entitlements = createPostgresGuildEntitlementStore(database);

      // 1. Webhook idempotency + outbox lifecycle
      const event = {
        eventId: "evt_billing_1",
        eventType: "invoice.paid",
        objectId: "in_1",
        customerId: "cus_1",
        createdAtMs: 1_000,
        payloadHash: "hash-1",
      };
      assert.deepEqual(await webhooks.accept(event), { accepted: true, outboxPending: true });
      assert.deepEqual(await webhooks.accept(event), { accepted: false, outboxPending: true });
      assert.deepEqual(await webhooks.listPendingOutbox(), [
        { eventId: "evt_billing_1", customerId: "cus_1" },
      ]);
      assert.deepEqual(await webhooks.readEvent("evt_billing_1"), {
        eventType: "invoice.paid",
        objectId: "in_1",
      });
      await webhooks.markOutboxSent("evt_billing_1", 1_500);
      assert.deepEqual(await webhooks.listPendingOutbox(), []);
      assert.deepEqual(await webhooks.accept(event), { accepted: false, outboxPending: false });
      assert.equal(await webhooks.markProcessed("evt_billing_1", 2_000), true);
      // Terminal must not overwrite an already-processed event
      await webhooks.markTerminal("evt_billing_1", "late_error", 2_500);
      assert.equal(await webhooks.markProcessed("evt_billing_1", 3_000), true);

      // 2. Grace expiry downgrades assigned guilds atomically
      await syncStore.bindCustomer("owner-1", "cus_1", 1_000);
      assert.equal(await webhooks.readOwnerId("cus_1"), "owner-1");
      const generation = await syncStore.acquireOwnerSync("owner-1", 4_000, 10_000);
      assert.ok(generation !== null);
      assert.equal(
        await syncStore.commitOwnerSync({
          ownerId: "owner-1",
          generation,
          projection: {
            ownerId: "owner-1",
            customerId: "cus_1",
            subscriptionId: "sub_1",
            priceId: "price_prem_m",
            productId: "prod_prem",
            plan: "premium",
            frequency: "monthly",
            status: "past_due",
            currentPeriodStartMs: 1_000,
            currentPeriodEndMs: 5_000,
            cancelAtPeriodEnd: false,
            cancelledAtMs: null,
            latestInvoiceId: "in_1",
            scheduleId: null,
            observedAtMs: 4_000,
            quarantineReason: null,
            graceStartedAtMs: 4_000,
            graceEndsAtMs: 6_000,
            graceExpiredAtMs: null,
          },
          operation: null,
        }),
        true,
      );
      await database.execute(
        `INSERT INTO billing_guild_assignments (guild_id, owner_id, stripe_subscription_id, assigned_at_ms)
         VALUES ('guild-grace-1', 'owner-1', 'sub_1', 4000)`,
      );
      await database.execute(
        `INSERT INTO guild_entitlements (guild_id, plan, updated_at_ms)
         VALUES ('guild-grace-1', 'premium', 4000)`,
      );

      const sevenDaysMs = 604_800_000;
      assert.deepEqual(await grace.listDueGraceOwners(4_000 + sevenDaysMs - 1), []);
      assert.deepEqual(await grace.listDueGraceOwners(4_000 + sevenDaysMs), ["owner-1"]);
      await grace.expireGrace("owner-1", 4_000 + sevenDaysMs + 500);
      assert.deepEqual(await grace.listDueGraceOwners(4_000 + sevenDaysMs + 1_000), []);
      assert.equal((await entitlements.readGuildEntitlement("guild-grace-1")).tier, "free");

      // 3. Reconciliation failure escalation opens support case on terminal attempt & support store resolves it
      await grace.recordFailure("owner-1", "stripe_timeout", 7_000, 2);
      const beforeTerminal = await database.query<{ id: string }>(
        "SELECT id FROM billing_support_cases WHERE owner_id = 'owner-1'",
      );
      assert.equal(beforeTerminal.length, 0);
      await grace.recordFailure("owner-1", "stripe_timeout", 8_000, 2);
      const afterTerminal = await database.query<{ id: string; status: string }>(
        "SELECT id, status FROM billing_support_cases WHERE owner_id = 'owner-1'",
      );
      assert.deepEqual(afterTerminal, [{ id: "reconciliation:owner-1", status: "open" }]);
      const supportStore = new PostgresBillingSupportStore(database);
      await supportStore.setCaseStatus("reconciliation:owner-1", "resolved", 9_000);
      const resolved = await database.query<{ status: string; resolved_at_ms: string }>(
        "SELECT status, resolved_at_ms FROM billing_support_cases WHERE id = 'reconciliation:owner-1'",
      );
      assert.equal(resolved[0]?.status, "resolved");
      assert.equal(Number(resolved[0]?.resolved_at_ms), 9_000);
      await grace.clearFailure("owner-1");
    });
  },
);

test(
  "PostgreSQL Commerce financial operations store enforces lease fencing, quarantine incidents, and immutable ledger completion",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = new PostgresCommerceFinancialOperationsStore(database);
      await database.execute(
        `INSERT INTO commerce_connected_accounts
          (id, guild_id, stripe_account_id, status, country, default_currency,
           charges_enabled, payouts_enabled, details_submitted, created_at_ms, updated_at_ms)
         VALUES ('acct_1', 'guild-1', 'acct_stripe_1', 'active', 'AU', 'AUD', 1, 1, 1, 1000, 1000)`,
      );

      const action: CommerceFinancialAction = {
        id: "fin-action-1",
        connectedAccountId: "acct_1",
        guildId: "guild-1",
        actionType: "subscription.refund",
        entityType: "payment",
        entityId: "pay_1",
        actorUserId: "admin-1",
        reasonCode: "requested_by_customer",
        amountMinor: 500,
        currency: "AUD",
        accessAction: "remove_immediately",
        status: "processing",
        providerResultId: null,
        providerCompletedAtMs: null,
        reconciliationRequestedAtMs: null,
        attemptCount: 1,
        lastErrorCode: null,
        leaseToken: null,
        claimedAtMs: null,
        leaseExpiresAtMs: null,
        availableAtMs: 1_000,
        quarantinedAtMs: null,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
        completedAtMs: null,
      };

      assert.equal(
        await store.claimAction(action, { leaseToken: "lease-1", nowMs: 1_000, leaseMs: 10_000 }),
        "claimed",
      );
      // Active lease blocks competing worker
      assert.equal(
        await store.claimAction(action, { leaseToken: "lease-2", nowMs: 2_000, leaseMs: 10_000 }),
        "processing",
      );
      // Scope mismatch must throw
      await assert.rejects(
        () =>
          store.claimAction(
            { ...action, guildId: "guild-2" },
            { leaseToken: "lease-3", nowMs: 2_000, leaseMs: 10_000 },
          ),
        /commerce_financial_action_scope_mismatch/,
      );
      // Wrong lease token cannot mark provider completed or fail
      assert.equal(
        await store.markProviderCompleted(action.id, "wrong-lease", "re_1", 2_000),
        false,
      );
      assert.equal(await store.failAction(action.id, "wrong-lease", "stripe_500", 2_000), false);
      // Valid lease can fail and retry
      assert.equal(await store.failAction(action.id, "lease-1", "stripe_500", 2_000), true);
      assert.equal(
        await store.claimAction(action, { leaseToken: "lease-2", nowMs: 3_000, leaseMs: 10_000 }),
        "claimed",
      );
      assert.equal(await store.markProviderCompleted(action.id, "lease-2", "re_1", 3_500), true);
      assert.equal(await store.markReconciliationRequested(action.id, "lease-2", 3_600), true);
      assert.equal(
        await store.completeAction(
          {
            ...action,
            status: "completed",
            providerResultId: "re_1",
            providerCompletedAtMs: 3_500,
            reconciliationRequestedAtMs: 3_600,
            updatedAtMs: 4_000,
            completedAtMs: 4_000,
          },
          "lease-2",
        ),
        true,
      );
      assert.equal(
        await store.claimAction(action, { leaseToken: "lease-3", nowMs: 5_000, leaseMs: 10_000 }),
        "completed",
      );
      const ledgerRows = await database.query<{ id: string }>(
        "SELECT id FROM commerce_operations_ledger WHERE guild_id = 'guild-1'",
      );
      assert.equal(ledgerRows.length, 1);

      // Verify 5th failure quarantines action and creates incident row via ON CONFLICT SQL
      const doomed: CommerceFinancialAction = {
        ...action,
        id: "fin-action-quarantine",
        entityId: "pay_2",
      };
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const now = 10_000 + attempt * 100;
        const lease = `q-lease-${attempt}`;
        assert.equal(
          await store.claimAction(doomed, { leaseToken: lease, nowMs: now, leaseMs: 10_000 }),
          "claimed",
        );
        assert.equal(await store.failAction(doomed.id, lease, "stripe_down", now + 10), true);
      }
      assert.equal(
        await store.claimAction(doomed, {
          leaseToken: "q-lease-6",
          nowMs: 20_000,
          leaseMs: 10_000,
        }),
        "quarantined",
      );
      const incidents = await database.query<{ id: string; severity: string }>(
        "SELECT id, severity FROM commerce_incidents WHERE guild_id = 'guild-1'",
      );
      assert.deepEqual(incidents, [
        { id: "commerce-financial-action:fin-action-quarantine", severity: "critical" },
      ]);
    });
  },
);

test(
  "PostgreSQL security token & credential stores enforce single-use consumption, capability rotation/revocation, and guild scoping",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      // 1. One-time token concurrent claim admits exactly one winner
      const tokens = createPostgresOneTimeTokenStore(database);
      const claims = await Promise.all([
        tokens.consume({
          nonce: "tok-nonce-1",
          consumedAtMs: 1_000,
          expiresAtMs: 5_000,
        }),
        tokens.consume({
          nonce: "tok-nonce-1",
          consumedAtMs: 1_000,
          expiresAtMs: 5_000,
        }),
      ]);
      assert.equal(claims.filter(Boolean).length, 1);
      assert.equal(
        await tokens.consume({
          nonce: "tok-expired",
          consumedAtMs: 5_000,
          expiresAtMs: 5_000,
        }),
        false,
      );

      // 2. Ticket transcript capability issue / authorize / rotate / revoke / discard / retention
      const capabilities = createPostgresTicketTranscriptCapabilityStore(database);
      await capabilities.issue({
        objectId: "obj-1",
        guildId: "guild-1",
        channelId: "chan-1",
        accessToken: "secret-token-v1",
        createdAtMs: 1_000,
        expiresAtMs: 10_000,
        retentionExpiresAtMs: 20_000,
      });
      assert.deepEqual(
        await capabilities.authorize({
          guildId: "guild-1",
          channelId: "chan-1",
          accessToken: "secret-token-v1",
          nowMs: 2_000,
        }),
        { objectId: "obj-1" },
      );
      assert.equal(
        await capabilities.authorize({
          guildId: "guild-2",
          channelId: "chan-1",
          accessToken: "secret-token-v1",
          nowMs: 2_000,
        }),
        null,
      );
      assert.equal(
        await capabilities.revoke({ guildId: "guild-1", channelId: "chan-1", revokedAtMs: 3_000 }),
        true,
      );
      assert.equal(
        await capabilities.authorize({
          guildId: "guild-1",
          channelId: "chan-1",
          accessToken: "secret-token-v1",
          nowMs: 3_500,
        }),
        null,
      );
      const rotated = await capabilities.rotate({
        guildId: "guild-1",
        channelId: "chan-1",
        accessToken: "secret-token-v2",
        rotatedAtMs: 4_000,
        expiresAtMs: 99_999,
      });
      assert.deepEqual(rotated, { expiresAtMs: 20_000 });
      assert.deepEqual(
        await capabilities.authorize({
          guildId: "guild-1",
          channelId: "chan-1",
          accessToken: "secret-token-v2",
          nowMs: 5_000,
        }),
        { objectId: "obj-1" },
      );
      assert.equal(
        await capabilities.discard({
          objectId: "obj-1",
          guildId: "guild-1",
          channelId: "chan-1",
          discardedAtMs: 6_000,
        }),
        true,
      );
      assert.equal((await capabilities.listRetentionExpired(6_000, 10)).length, 1);
      assert.equal(
        await capabilities.deleteRetentionExpired({ objectId: "obj-1", nowMs: 6_000 }),
        true,
      );

      // 3. White-label bot & server-level credential stores
      const bots = createPostgresWhiteLabelBotStore(database);
      await bots.upsertWhiteLabelBot({
        guildId: "guild-1",
        applicationId: "app-1",
        botUserId: "bot-1",
        displayName: "Clan Bot",
        brandFooterText: "Powered by Clan",
        status: "active",
        tokenSecretRef: "ref-1",
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      assert.equal((await bots.readWhiteLabelBot("guild-1"))?.displayName, "Clan Bot");
      // Active query joins billing_guild_assignments + billing_subscriptions (premium_plus)
      assert.deepEqual(await bots.listActiveWhiteLabelBots(), []);

      const creds = createPostgresServerLevelCredentialStore(database);
      await creds.upsert({
        credentialId: "cred-1",
        guildId: "guild-1",
        configuredGameServerId: "srv-1",
        purpose: "webhook_secret",
        envelope: { version: 1, keyVersion: 1, nonce: "n1", ciphertext: "ct1" },
        fingerprint: "fp-1",
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      assert.equal((await creds.readById("cred-1"))?.fingerprint, "fp-1");
      assert.equal((await creds.readByOwner("srv-1", "webhook_secret"))?.credentialId, "cred-1");
      await creds.delete("cred-1", "wrong-server");
      assert.ok(await creds.readById("cred-1"));
      await creds.delete("cred-1", "srv-1");
      assert.equal(await creds.readById("cred-1"), null);
    });
  },
);

test(
  "PostgreSQL feature stores (revisions, managed messages, templates, verification, ban cases, marketplace, setup) persist and isolate by Guild",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      // 1. Configuration revisions + head-advancement triggers
      const revisions = createPostgresConfigurationRevisionStore(database);
      const auditConfig = {
        guildId: "guild-1",
        auditChannelId: "chan-audit",
        groupChannelIds: {},
        eventStates: { groups: {}, overrides: {} },
        updatedAtMs: 1_000,
      };
      const rev1 = {
        id: "rev-1",
        guildId: "guild-1",
        feature: "guild-audit-log" as const,
        resourceKey: "default",
        schemaVersion: 1,
        operation: "update" as const,
        source: "dashboard-save" as const,
        actorUserId: "user-1",
        operationId: "op-1",
        correlationId: "corr-1",
        previousRevisionId: null,
        restoredFromRevisionId: null,
        snapshotJson: JSON.stringify(auditConfig),
        snapshotHash: "sha-1",
        createdAtMs: 1_000,
      };
      await revisions.commitVersionedMutation!({
        feature: "guild-audit-log",
        current: null,
        next: auditConfig,
        baselineRevision: null,
        revision: rev1,
      });
      assert.equal(
        (
          await revisions.readHead({
            guildId: "guild-1",
            feature: "guild-audit-log",
            resourceKey: "default",
          })
        )?.id,
        "rev-1",
      );
      assert.equal(await revisions.readById({ guildId: "guild-2", revisionId: "rev-1" }), null);
      assert.equal(
        (
          await revisions.list({
            guildId: "guild-1",
            feature: "guild-audit-log",
            resourceKey: "default",
            beforeCreatedAtMs: null,
            limit: 10,
          })
        ).revisions.length,
        1,
      );

      // 2. Managed messages + message templates + out-of-band delete trigger
      const managed = createPostgresManagedMessageStore(database);
      await managed.registerMediaAsset("guild-1", "banner.png", 1_000);
      await managed.upsert(
        {
          id: "msg-1",
          guildId: "guild-1",
          internalName: "Welcome",
          channelId: "chan-1",
          messageId: "discord-msg-1",
          embeds: [{ title: "Hello", description: "World", fields: [] }],
          buttons: [],
          announcement: { roleIds: [], everyone: false, here: false, notifyOnCreate: false },
          status: "published",
          createdAtMs: 1_000,
          updatedAtMs: 1_000,
        },
        ["banner.png"],
      );
      assert.equal(await managed.countByGuild("guild-1"), 1);
      assert.equal(await managed.readById("guild-2", "msg-1"), null);
      await managed.markMissingByCanonicalMessage("guild-1", "chan-1", "discord-msg-1", 2_000);
      assert.equal((await managed.readById("guild-1", "msg-1"))?.status, "missing");

      const templates = createPostgresMessageTemplateStore(database);
      await templates.upsert({
        id: "tpl-1",
        guildId: "guild-1",
        internalName: "Greeting",
        embeds: [{ title: "Hi", description: "Welcome", fields: [] }],
        availableForTicketReplies: true,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      assert.equal((await templates.listTicketReplyTemplates("guild-1")).length, 1);
      await templates.delete("guild-2", "tpl-1");
      assert.equal(await templates.countByGuild("guild-1"), 1);
      await templates.delete("guild-1", "tpl-1");
      assert.equal(await templates.countByGuild("guild-1"), 0);

      // 3. Member verification store (atomic attempt claim + config/state)
      const verification = createPostgresMemberVerificationStore(database);
      await verification.upsertConfig({
        guildId: "guild-1",
        enabled: true,
        verifiedRoleId: "role-1",
        title: "Verify",
        description: "Click to verify",
        color: 0x5865f2,
        imageUrl: null,
        thumbnailUrl: null,
        rulesUrl: null,
        verifyButtonEmoji: null,
        deliveryMode: "channel",
        verificationMethod: "discord-button",
        welcomeChannelId: "chan-welcome",
        panelMessageId: "panel-1",
        updatedAtMs: 1_000,
      });
      assert.equal((await verification.readConfig("guild-1"))?.verifiedRoleId, "role-1");
      await verification.createVerificationAttempt({
        id: "attempt-1",
        guildId: "guild-1",
        userId: "user-1",
        messageId: "msg-v1",
        channelId: "chan-welcome",
        createdAtMs: 1_000,
        expiresAtMs: Date.now() + 60_000,
        usedAtMs: null,
      });
      const claimed = await Promise.all([
        verification.tryClaimVerificationAttempt("attempt-1", 2_000),
        verification.tryClaimVerificationAttempt("attempt-1", 2_000),
      ]);
      assert.equal(claimed.filter(Boolean).length, 1);

      // 4. Ban cases store
      const banCases = createPostgresBanCaseStore(database);
      await banCases.upsertConfig({
        guildId: "guild-1",
        enabled: true,
        forumChannelId: "forum-1",
        modRoleIds: ["mod-1"],
        updatedAtMs: 1_000,
      });
      await banCases.createBanCase({
        caseId: "case-1",
        guildId: "guild-1",
        sourceId: "src-1",
        publicId: "pub-1",
        subject: { platform: "steam", id: "76561198000000001" },
        username: "PlayerOne",
        status: "new",
        threadChannelId: "thread-1",
        threadMessageId: "starter-1",
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      assert.equal(
        (await banCases.readBanCaseBySubject("guild-1", "steam", "76561198000000001"))?.caseId,
        "case-1",
      );
      assert.equal(await banCases.readBanCase("guild-2", "case-1"), null);

      // 5. Marketplace store + optimistic notice refresh
      const marketplace = createPostgresMarketplaceStore(database);
      await marketplace.upsertMarketplaceConfig({
        guildId: "guild-1",
        enabled: true,
        noticeChannelId: "chan-market",
        noticeMessageId: null,
        logChannelId: null,
        serverOptions: [{ id: "eu1", label: "EU1", emoji: null }],
        noticeEmbed: DEFAULT_MARKETPLACE_NOTICE_EMBED,
        serverChoiceEnabled: true,
        additionalChoicesEnabled: false,
        additionalChoices: [],
        flowUpdatedAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      assert.equal(
        await marketplace.refreshMarketplaceNotice({
          guildId: "guild-1",
          channelId: "chan-market",
          previousMessageId: null,
          expectedUpdatedAtMs: 1_000,
          messageId: "notice-1",
          updatedAtMs: 2_000,
        }),
        true,
      );
      assert.equal(
        await marketplace.refreshMarketplaceNotice({
          guildId: "guild-1",
          channelId: "chan-market",
          previousMessageId: null,
          expectedUpdatedAtMs: 1_000,
          messageId: "notice-stale",
          updatedAtMs: 2_500,
        }),
        false,
      );

      // 6. Feature setup store
      const setup = createPostgresFeatureSetupStore(database);
      await setup.createRun({
        id: "run-1",
        guildId: "guild-1",
        featureKey: "lfg",
        definitionVersion: 1,
        status: "running",
        actorUserId: "user-1",
        choices: {},
        failureDependencyKey: null,
        failureMessage: null,
        pendingCreationDependencyKey: null,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
        completedAtMs: null,
        resolutions: [],
      });
      assert.equal((await setup.readActiveRun("guild-1", "lfg"))?.id, "run-1");
      assert.equal(await setup.readActiveRun("guild-2", "lfg"), null);
    });
  },
);
