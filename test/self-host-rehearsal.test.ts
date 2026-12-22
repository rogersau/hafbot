import assert from "node:assert/strict";
import { randomBytes, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createNodeHost } from "../src/node/host";
import { createRuntimeApp } from "../src/runtime/app";
import { readSelfHostedSite } from "../src/runtime/self-hosted-site";
import { createWebhookCredentialKeyRing } from "../src/security/webhook-credentials";
import { getGuildEntitlementLimits } from "../src/types";
import { SqliteD1Database } from "./support/sqlite-d1-database";
import { createSqliteContext } from "./support/sqlite/runtime/sqlite-context";
import type { Env } from "./support/test-env";

interface EphemeralRehearsalBundle {
  publicOrigin: string;
  operatorName: string;
  supportUrl: string;
  termsUrl: string;
  privacyUrl: string;
  statusToken: string;
  discordApplicationId: string;
  discordBotUserId: string;
  discordBotToken: string;
  discordPublicKey: string;
  componentIdSigningSecret: string;
  evidenceMediaSigningSecret: string;
  webhookCredentialKeyV1: string;
  signDiscord(timestamp: string, body: string): Promise<string>;
}

async function createEphemeralRehearsalBundle(): Promise<EphemeralRehearsalBundle> {
  const keyPair = (await webcrypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const rawPublicKey = new Uint8Array(await webcrypto.subtle.exportKey("raw", keyPair.publicKey));
  return {
    publicOrigin: "https://rehearsal.example",
    operatorName: "Independent Rehearsal Operator",
    supportUrl: "https://support.rehearsal.example/help",
    termsUrl: "https://policies.rehearsal.example/terms",
    privacyUrl: "https://policies.rehearsal.example/privacy",
    statusToken: `rehearsal_status_${randomBytes(24).toString("hex")}`,
    discordApplicationId: "912345678901234567",
    discordBotUserId: "912345678901234568",
    discordBotToken: `rehearsal-dummy-bot-token-${randomBytes(12).toString("hex")}`,
    discordPublicKey: Buffer.from(rawPublicKey).toString("hex"),
    componentIdSigningSecret: randomBytes(32).toString("hex"),
    evidenceMediaSigningSecret: randomBytes(32).toString("hex"),
    webhookCredentialKeyV1: randomBytes(32).toString("base64"),
    async signDiscord(timestamp: string, body: string): Promise<string> {
      const signature = await webcrypto.subtle.sign(
        "Ed25519",
        keyPair.privateKey,
        new TextEncoder().encode(`${timestamp}${body}`),
      );
      return Buffer.from(signature).toString("hex");
    },
  };
}

function createSelfHostedRuntime(
  database: SqliteD1Database,
  bundle: EphemeralRehearsalBundle,
  overrides: Partial<Env> = {},
) {
  const context = createSqliteContext({
    HAF_DB: database.d1,
    HAF_DEPLOYMENT_MODE: "self-hosted",
    BETTER_AUTH_URL: bundle.publicOrigin,
    SELF_HOSTED_OPERATOR_NAME: bundle.operatorName,
    SELF_HOSTED_SUPPORT_URL: bundle.supportUrl,
    SELF_HOSTED_TERMS_URL: bundle.termsUrl,
    SELF_HOSTED_PRIVACY_URL: bundle.privacyUrl,
    DISCORD_PUBLIC_KEY: bundle.discordPublicKey,
    DISCORD_BOT_TOKEN: bundle.discordBotToken,
    BOT_USER_ID: bundle.discordBotUserId,
    DISCORD_APPLICATION_ID: bundle.discordApplicationId,
    COMPONENT_ID_SIGNING_SECRET: bundle.componentIdSigningSecret,
    EVIDENCE_MEDIA_SIGNING_SECRET: bundle.evidenceMediaSigningSecret,
    WEBHOOK_CREDENTIAL_KEY_V1: bundle.webhookCredentialKeyV1,
    COMMERCE_ENABLED: "false",
    ...overrides,
  } as Env);
  // Real Ed25519 verification runs end-to-end; no verifyDiscordRequest mock is injected.
  const app = createRuntimeApp({
    ...context,
    landingPriceCatalog: { read: async () => assert.fail("Hosted pricing must never be read") },
  });
  return { app, context };
}

test("self-host templates keep safe defaults and never embed live credentials", () => {
  const envExample = readFileSync("infra/self-host/.env.example", "utf8");
  const compose = readFileSync("infra/self-host/compose.yaml", "utf8");
  const composeSource = readFileSync("infra/self-host/compose.source.yaml", "utf8");
  const composeTunnel = readFileSync("infra/self-host/compose.tunnel.yaml", "utf8");

  assert.match(envExample, /^HAF_DEPLOYMENT_MODE=self-hosted$/m);
  assert.match(envExample, /^HAF_MAINTENANCE_MODE=true$/m);
  assert.match(envExample, /^HAF_GATEWAY_ENABLED=false$/m);
  assert.match(envExample, /^HAF_JOBS_ENABLED=false$/m);
  assert.match(envExample, /^HAF_SCHEDULER_ENABLED=false$/m);
  assert.match(envExample, /^COMMERCE_ENABLED=false$/m);
  assert.match(envExample, /^WEBHOOK_CREDENTIAL_KEY_V1=replace-/m);
  assert.match(envExample, /^DISCORD_BOT_TOKEN=replace-/m);
  assert.match(compose, /127\.0\.0\.1:\$\{HAF_BIND_PORT:-8080\}:8080/);
  assert.match(compose, /read_only:\s*true/);
  assert.match(compose, /no-new-privileges:true/);
  assert.match(compose, /internal:\s*true/);
  assert.match(composeSource, /target:\s*runtime/);
  assert.match(composeTunnel, /\/run\/secrets\/tunnel-token:ro/);
  assert.match(composeTunnel, /user:\s*"65532:65532"/);
});

function createDisabledComponent(name: string) {
  return {
    async start() {},
    async stop() {},
    isReady: () => true,
    status: () => ({ name, enabled: false }),
  };
}

function createRehearsalHostRuntime(app: { fetch(request: Request): Promise<Response> }) {
  return {
    fetch: (request: Request) => app.fetch(request),
    isReady: () => true,
    status: () => ({ deploymentMode: "self-hosted", persistence: "sqlite-rehearsal" }),
    components: {
      gateway: createDisabledComponent("gateway"),
      jobs: createDisabledComponent("jobs"),
      scheduler: createDisabledComponent("scheduler"),
    },
  };
}

test("secret-free self-hosting rehearsal validates bring-up fencing, signed interactions, and core entitlements", async (t) => {
  const bundle = await createEphemeralRehearsalBundle();
  const keyRing = await createWebhookCredentialKeyRing({ keyV1: bundle.webhookCredentialKeyV1 });
  assert.equal(keyRing.activeWriteVersion, 1);

  const site = readSelfHostedSite({
    HAF_DEPLOYMENT_MODE: "self-hosted",
    BETTER_AUTH_URL: bundle.publicOrigin,
    SELF_HOSTED_OPERATOR_NAME: bundle.operatorName,
    SELF_HOSTED_SUPPORT_URL: bundle.supportUrl,
    SELF_HOSTED_TERMS_URL: bundle.termsUrl,
    SELF_HOSTED_PRIVACY_URL: bundle.privacyUrl,
  });
  assert.equal(site?.operatorName, bundle.operatorName);
  assert.equal(site?.publicUrl, bundle.publicOrigin);

  const database = new SqliteD1Database();
  t.after(() => database.close());

  // Phase 1: Initial bring-up with HAF_MAINTENANCE_MODE=true (Step 3 of self-hosting guide)
  const { app: bringUpApp, context: bringUpContext } = createSelfHostedRuntime(database, bundle);
  const bringUpHost = createNodeHost({
    role: "all",
    hostname: "127.0.0.1",
    port: 0,
    publicOrigin: bundle.publicOrigin,
    statusToken: bundle.statusToken,
    requireStatusToken: true,
    maintenanceMode: true,
    shutdownTimeoutMs: 1_000,
    createRuntime: () => createRehearsalHostRuntime(bringUpApp),
  });
  const bringUpAddress = await bringUpHost.start();
  t.after(async () => {
    if (bringUpHost.state !== "stopped") await bringUpHost.shutdown("rehearsal_cleanup");
  });
  const bringUpUrl = `http://127.0.0.1:${bringUpAddress.port}`;

  const liveRes = await fetch(`${bringUpUrl}/health/live`);
  assert.equal(liveRes.status, 200);
  assert.deepEqual(await liveRes.json(), { status: "live" });

  const readyRes = await fetch(`${bringUpUrl}/health/ready`);
  assert.equal(readyRes.status, 200);
  const readyJson = (await readyRes.json()) as {
    status: string;
    checks: Record<string, boolean>;
  };
  assert.equal(readyJson.status, "ready");
  assert.equal(readyJson.checks.runtime, true);

  assert.equal((await fetch(`${bringUpUrl}/internal/status`)).status, 404);
  assert.equal(
    (
      await fetch(`${bringUpUrl}/internal/status`, {
        headers: { authorization: "Bearer invalid-rehearsal-token" },
      })
    ).status,
    404,
  );
  const statusRes = await fetch(`${bringUpUrl}/internal/status`, {
    headers: { authorization: `Bearer ${bundle.statusToken}` },
  });
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as { state: string; maintenanceMode: boolean };
  assert.equal(statusJson.state, "ready");
  assert.equal(statusJson.maintenanceMode, true);

  const homeRes = await fetch(`${bringUpUrl}/`, { redirect: "manual" });
  assert.equal(homeRes.status, 302);
  assert.equal(homeRes.headers.get("location"), `${bundle.publicOrigin}/admin`);
  assert.equal(homeRes.headers.get("cache-control"), "no-store");

  const changelogRes = await fetch(`${bringUpUrl}/changelog`, { redirect: "manual" });
  assert.equal(changelogRes.status, 302);
  assert.equal(changelogRes.headers.get("location"), "https://github.com/rogersau/hafbot/releases");

  const termsRes = await fetch(`${bringUpUrl}/terms`, { redirect: "manual" });
  assert.equal(termsRes.status, 302);
  assert.equal(termsRes.headers.get("location"), bundle.termsUrl);

  const privacyRes = await fetch(`${bringUpUrl}/privacy`, { redirect: "manual" });
  assert.equal(privacyRes.status, 302);
  assert.equal(privacyRes.headers.get("location"), bundle.privacyUrl);

  assert.equal(
    (await fetch(`${bringUpUrl}/.well-known/microsoft-identity-association.json`)).status,
    404,
  );

  const timestamp = String(Math.floor(Date.now() / 1000));
  const pingBody = JSON.stringify({ type: 1 });
  const pingSignature = await bundle.signDiscord(timestamp, pingBody);

  const fencedInteractions = await fetch(`${bringUpUrl}/interactions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature-ed25519": pingSignature,
      "x-signature-timestamp": timestamp,
    },
    body: pingBody,
  });
  assert.equal(fencedInteractions.status, 503);
  assert.equal(fencedInteractions.headers.get("x-haf-maintenance"), "read-only");

  const fencedAuth = await fetch(`${bringUpUrl}/api/auth/callback/discord`);
  assert.equal(fencedAuth.status, 503);
  assert.equal(fencedAuth.headers.get("x-haf-maintenance"), "read-only");

  // Full self-hosted core entitlements with zero Stripe configuration or billing rows.
  const entitlement =
    await bringUpContext.stores.guildEntitlements.readGuildEntitlement("999888777666555444");
  const limits = getGuildEntitlementLimits(entitlement.tier);
  assert.equal(entitlement.tier, "premium_plus");
  assert.equal(limits.paidFeatures, true);

  await bringUpHost.shutdown("switch_to_live_phase");

  // Phase 2: Live activation with HAF_MAINTENANCE_MODE=false (Step 5 of self-hosting guide)
  const { app: liveApp } = createSelfHostedRuntime(database, bundle);
  const liveHost = createNodeHost({
    role: "all",
    hostname: "127.0.0.1",
    port: 0,
    publicOrigin: bundle.publicOrigin,
    statusToken: bundle.statusToken,
    requireStatusToken: true,
    maintenanceMode: false,
    shutdownTimeoutMs: 1_000,
    createRuntime: () => createRehearsalHostRuntime(liveApp),
  });
  const liveAddress = await liveHost.start();
  t.after(async () => {
    if (liveHost.state !== "stopped") await liveHost.shutdown("rehearsal_cleanup");
  });
  const liveUrl = `http://127.0.0.1:${liveAddress.port}`;

  const badSignatureRes = await fetch(`${liveUrl}/interactions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature-ed25519": "00".repeat(64),
      "x-signature-timestamp": timestamp,
    },
    body: pingBody,
  });
  assert.equal(badSignatureRes.status, 401);

  const signedPingRes = await fetch(`${liveUrl}/interactions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature-ed25519": pingSignature,
      "x-signature-timestamp": timestamp,
    },
    body: pingBody,
  });
  assert.equal(signedPingRes.status, 200);
  assert.deepEqual(await signedPingRes.json(), { type: 1 });

  const helpBody = JSON.stringify({
    type: 2,
    id: "rehearsal-help-command",
    guild_id: "999888777666555444",
    data: { name: "help" },
  });
  const helpSignature = await bundle.signDiscord(timestamp, helpBody);
  const signedHelpRes = await fetch(`${liveUrl}/interactions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature-ed25519": helpSignature,
      "x-signature-timestamp": timestamp,
    },
    body: helpBody,
  });
  assert.equal(signedHelpRes.status, 200);
  const helpJson = (await signedHelpRes.json()) as {
    type: number;
    data: { flags: number; content: string };
  };
  assert.equal(helpJson.type, 4);
  assert.equal(helpJson.data.flags, 64);
  assert.match(helpJson.data.content, /https:\/\/rehearsal\.example\/admin/);
  assert.match(helpJson.data.content, /https:\/\/support\.rehearsal\.example\/help/);
  assert.doesNotMatch(helpJson.data.content, /https:\/\/hafbot\.xyz|plan limits/);

  const installRes = await fetch(`${liveUrl}/install`, { redirect: "manual" });
  assert.equal(installRes.status, 302);
  const installLocation = new URL(installRes.headers.get("location") ?? "https://invalid.example");
  assert.equal(
    installLocation.origin + installLocation.pathname,
    "https://discord.com/oauth2/authorize",
  );
  assert.equal(installLocation.searchParams.get("client_id"), bundle.discordApplicationId);
  assert.equal((await fetch(`${liveUrl}/not-a-real-route`)).status, 404);
});

test("self-hosted rehearsal without configured policy URLs returns 503 notices free of hosted branding", async (t) => {
  const bundle = await createEphemeralRehearsalBundle();
  const database = new SqliteD1Database();
  t.after(() => database.close());

  const { app } = createSelfHostedRuntime(database, bundle, {
    SELF_HOSTED_TERMS_URL: "",
    SELF_HOSTED_PRIVACY_URL: "",
  });
  const host = createNodeHost({
    role: "all",
    hostname: "127.0.0.1",
    port: 0,
    publicOrigin: bundle.publicOrigin,
    statusToken: bundle.statusToken,
    requireStatusToken: true,
    maintenanceMode: false,
    shutdownTimeoutMs: 1_000,
    createRuntime: () => createRehearsalHostRuntime(app),
  });
  const address = await host.start();
  t.after(async () => {
    if (host.state !== "stopped") await host.shutdown("rehearsal_cleanup");
  });
  const baseUrl = `http://127.0.0.1:${address.port}`;

  for (const policy of ["terms", "privacy"]) {
    const response = await fetch(`${baseUrl}/${policy}`);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    const html = await response.text();
    assert.match(html, /Independent Rehearsal Operator/);
    assert.doesNotMatch(html, /https:\/\/hafbot\.xyz|discord\.gg/);
  }
});
