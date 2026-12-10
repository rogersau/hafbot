import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";

import { user } from "../src/db/postgres/auth-schema";
import { createNodeHost } from "../src/node/host";
import { createPostgresNodeRuntime } from "../src/node/postgres-runtime";
import { createPostgresDatabaseCapabilityFromEnvironment } from "../src/runtime/postgres/postgres-capability";
import { createPostgresCustomerAuth } from "../src/runtime/postgres/postgres-customer-auth";
import { InMemoryObjectStore } from "./support/in-memory-object-store";
import { resetPostgresTestDatabase } from "./support/postgres";

const postgresUrl = process.env.TEST_POSTGRES_URL;

test(
  "live Node + PostgreSQL HTTP stack verifies Discord Ed25519 interactions, Better Auth Admin API persistence, and Stripe billing webhooks",
  { skip: postgresUrl ? false : "TEST_POSTGRES_URL is not configured" },
  async () => {
    assert.ok(postgresUrl);
    const parsedUrl = new URL(postgresUrl);
    assert.ok(
      ["127.0.0.1", "localhost"].includes(parsedUrl.hostname) &&
        parsedUrl.pathname.endsWith("_test"),
      "Use a disposable local database ending in _test.",
    );

    const database = createPostgresDatabaseCapabilityFromEnvironment({
      DATABASE_URL: postgresUrl,
      NODE_ENV: "test",
      PG_POOL_MAX: "4",
    });
    await resetPostgresTestDatabase(database);

    // Generate a real Ed25519 keypair for Discord interaction signature verification.
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const spkiDer = publicKey.export({ format: "der", type: "spki" });
    const discordPublicKeyHex = Buffer.from(spkiDer).subarray(-32).toString("hex");
    const betterAuthSecret = "e2e-http-secret-long-enough-for-better-auth-32bytes";
    const stripeWebhookSecret = "whsec_e2e_test_secret";

    const host = createNodeHost({
      role: "all",
      hostname: "127.0.0.1",
      port: 0,
      statusToken: "e2e-status-token",
      staticRoot: "does-not-exist",
      createRuntime: (lifecycle) =>
        createPostgresNodeRuntime({
          environment: {
            DATABASE_URL: postgresUrl,
            NODE_ENV: "test",
            STAGING_MODE: "true",
            DISCORD_PUBLIC_KEY: discordPublicKeyHex,
            DISCORD_BOT_TOKEN: "e2e-bot-token",
            BOT_USER_ID: "123456789012345678",
            BETTER_AUTH_SECRET: betterAuthSecret,
            BETTER_AUTH_URL: "http://127.0.0.1",
            DISCORD_OAUTH_CLIENT_ID: "discord-client-id",
            DISCORD_OAUTH_CLIENT_SECRET: "discord-client-secret",
            STRIPE_SECRET_KEY: "sk_test_e2e",
            STRIPE_WEBHOOK_SECRET: stripeWebhookSecret,
            STRIPE_API_VERSION: "2026-02-25.clover",
            STRIPE_PORTAL_CONFIGURATION_ID: "bpc_test",
            STRIPE_PREMIUM_PRODUCT_ID: "prod_prem",
            STRIPE_PREMIUM_MONTHLY_PRICE_ID: "price_prem_m",
            STRIPE_PREMIUM_YEARLY_PRICE_ID: "price_prem_y",
            STRIPE_PREMIUM_PLUS_PRODUCT_ID: "prod_prem_plus",
            STRIPE_PREMIUM_PLUS_MONTHLY_PRICE_ID: "price_prem_plus_m",
            STRIPE_PREMIUM_PLUS_YEARLY_PRICE_ID: "price_prem_plus_y",
            HAF_GATEWAY_ENABLED: "false",
            HAF_JOBS_ENABLED: "false",
            HAF_SCHEDULER_ENABLED: "false",
          },
          lifecycle,
          objects: new InMemoryObjectStore(),
        }),
    });

    const address = await host.start();
    const origin = `http://127.0.0.1:${address.port}`;
    try {
      // 1. Discord /interactions: tampered signature fails closed (401), real Ed25519 PING succeeds (200 type: 1)
      const pingBody = JSON.stringify({ type: 1 });
      const timestamp = String(Math.floor(Date.now() / 1000));
      const validSignature = sign(null, Buffer.from(timestamp + pingBody), privateKey).toString(
        "hex",
      );

      const badInteraction = await fetch(`${origin}/interactions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-signature-ed25519": "0".repeat(128),
          "x-signature-timestamp": timestamp,
        },
        body: pingBody,
      });
      assert.equal(badInteraction.status, 401);

      const goodInteraction = await fetch(`${origin}/interactions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-signature-ed25519": validSignature,
          "x-signature-timestamp": timestamp,
        },
        body: pingBody,
      });
      assert.equal(goodInteraction.status, 200);
      assert.deepEqual(await goodInteraction.json(), { type: 1 });

      // 2. Better Auth + Admin API persistence round-trip against PostgreSQL
      const unauthProfile = await fetch(`${origin}/admin/api/profile/preferences`);
      assert.equal(unauthProfile.status, 401);

      const now = new Date();
      await database.drizzle.insert(user).values({
        id: "e2e-user-1",
        name: "E2E Admin",
        email: "e2e@example.test",
        emailVerified: true,
        image: null,
        discordUserId: "999888777666555444",
        createdAt: now,
        updatedAt: now,
      });
      const auth = createPostgresCustomerAuth({
        database,
        betterAuthSecret,
        betterAuthUrl: origin,
        discordOAuthClientId: "discord-client-id",
        discordOAuthClientSecret: "discord-client-secret",
      });
      const context = await auth.$context;
      const session = await context.internalAdapter.createSession("e2e-user-1");
      const sessionSig = createHmac("sha256", betterAuthSecret)
        .update(session.token)
        .digest("base64");
      const cookie = `better-auth.session_token=${encodeURIComponent(`${session.token}.${sessionSig}`)}`;

      const patchPrefs = await fetch(`${origin}/admin/api/profile/preferences`, {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ theme: "dark", emailNotifications: false }),
      });
      assert.equal(patchPrefs.status, 200);
      const patched = (await patchPrefs.json()) as {
        theme: string;
        emailNotifications: boolean;
      };
      assert.equal(patched.theme, "dark");
      assert.equal(patched.emailNotifications, false);

      const getPrefs = await fetch(`${origin}/admin/api/profile/preferences`, {
        headers: { cookie },
      });
      assert.equal(getPrefs.status, 200);
      const loaded = (await getPrefs.json()) as {
        theme: string;
        emailNotifications: boolean;
      };
      assert.equal(loaded.theme, "dark");
      assert.equal(loaded.emailNotifications, false);

      // 3. Stripe billing webhook: bad signature rejected (400), signed event persisted & deduplicated in PostgreSQL
      const stripeBody = JSON.stringify({
        id: "evt_e2e_live_1",
        type: "invoice.paid",
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: "in_e2e_1", customer: "cus_e2e_1" } },
      });
      const badStripe = await fetch(`${origin}/api/billing/stripe-webhook`, {
        method: "POST",
        headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=deadbeef" },
        body: stripeBody,
      });
      assert.equal(badStripe.status, 400);

      const stripeTs = Math.floor(Date.now() / 1000);
      const stripeSig = createHmac("sha256", stripeWebhookSecret)
        .update(`${stripeTs}.${stripeBody}`)
        .digest("hex");
      const stripeHeaders = {
        "content-type": "application/json",
        "stripe-signature": `t=${stripeTs},v1=${stripeSig}`,
      };
      const firstStripe = await fetch(`${origin}/api/billing/stripe-webhook`, {
        method: "POST",
        headers: stripeHeaders,
        body: stripeBody,
      });
      assert.equal(firstStripe.status, 200);
      assert.deepEqual(await firstStripe.json(), { received: true, duplicate: false });

      const replayStripe = await fetch(`${origin}/api/billing/stripe-webhook`, {
        method: "POST",
        headers: stripeHeaders,
        body: stripeBody,
      });
      assert.equal(replayStripe.status, 200);
      assert.deepEqual(await replayStripe.json(), { received: true, duplicate: true });

      const persistedEvents = await database.query<{ event_id: string }>(
        "SELECT event_id FROM billing_webhook_events WHERE event_id = 'evt_e2e_live_1'",
      );
      assert.equal(persistedEvents.length, 1);
    } finally {
      await host.shutdown("test_complete");
      await database.close();
    }
  },
);
