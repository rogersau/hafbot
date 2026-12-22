import { randomBytes, webcrypto } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REQUIRED_ENV_KEYS = [
  "HAF_IMAGE",
  "POSTGRES_PASSWORD",
  "DATABASE_URL",
  "PG_ALLOW_INSECURE_DOCKER_NETWORK",
  "HAF_BIND_PORT",
  "HAF_ROLE",
  "HAF_DEPLOYMENT_MODE",
  "SELF_HOSTED_OPERATOR_NAME",
  "SELF_HOSTED_SUPPORT_URL",
  "SELF_HOSTED_TERMS_URL",
  "SELF_HOSTED_PRIVACY_URL",
  "HAF_PUBLIC_ORIGIN",
  "HAF_STATUS_TOKEN",
  "HAF_GATEWAY_ENABLED",
  "HAF_JOBS_ENABLED",
  "HAF_SCHEDULER_ENABLED",
  "HAF_MAINTENANCE_MODE",
  "DISCORD_PUBLIC_KEY",
  "DISCORD_BOT_TOKEN",
  "BOT_USER_ID",
  "DISCORD_APPLICATION_ID",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "DISCORD_OAUTH_CLIENT_ID",
  "DISCORD_OAUTH_CLIENT_SECRET",
  "COMPONENT_ID_SIGNING_SECRET",
  "EVIDENCE_MEDIA_SIGNING_SECRET",
  "WEBHOOK_CREDENTIAL_KEY_V1",
  "COMMERCE_ENABLED",
];

const PLACEHOLDER_ONLY_KEYS = [
  "POSTGRES_PASSWORD",
  "HAF_STATUS_TOKEN",
  "DISCORD_PUBLIC_KEY",
  "DISCORD_BOT_TOKEN",
  "BOT_USER_ID",
  "DISCORD_APPLICATION_ID",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "BETTER_AUTH_SECRET",
  "DISCORD_OAUTH_CLIENT_ID",
  "DISCORD_OAUTH_CLIENT_SECRET",
  "COMPONENT_ID_SIGNING_SECRET",
  "EVIDENCE_MEDIA_SIGNING_SECRET",
  "WEBHOOK_CREDENTIAL_KEY_V1",
];

const PLACEHOLDER_PATTERN = /^(?:replace-|https:\/\/replace-me|https:\/\/bot\.example\.com)/i;

export function parseEnvTemplate(source) {
  const entries = new Map();
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    entries.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return entries;
}

export async function createEphemeralEd25519Signer() {
  const pair = await webcrypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const publicKeyBytes = new Uint8Array(await webcrypto.subtle.exportKey("raw", pair.publicKey));
  const publicKeyHex = Buffer.from(publicKeyBytes).toString("hex");
  return {
    publicKeyHex,
    async sign(timestamp, body) {
      const signature = await webcrypto.subtle.sign(
        "Ed25519",
        pair.privateKey,
        new TextEncoder().encode(`${timestamp}${body}`),
      );
      return Buffer.from(signature).toString("hex");
    },
  };
}

export async function buildEphemeralSelfHostEnv({
  image = "haf-bot:rehearsal",
  publicOrigin = "https://rehearsal.example",
  operatorName = "Independent Rehearsal Operator",
  supportUrl = "https://support.rehearsal.example/help",
  termsUrl = "https://policies.rehearsal.example/terms",
  privacyUrl = "https://policies.rehearsal.example/privacy",
  maintenanceMode = true,
  bindPort = "0",
} = {}) {
  const signer = await createEphemeralEd25519Signer();
  const postgresPassword = `rehearsal_${randomBytes(24).toString("hex")}`;
  const statusToken = `rehearsal_status_${randomBytes(24).toString("hex")}`;
  const applicationId = "912345678901234567";
  const botUserId = "912345678901234568";
  const env = {
    HAF_IMAGE: image,
    POSTGRES_PASSWORD: postgresPassword,
    DATABASE_URL: `postgresql://haf:${postgresPassword}@postgres:5432/haf?sslmode=disable`,
    PG_ALLOW_INSECURE_DOCKER_NETWORK: "true",
    HAF_BIND_PORT: String(bindPort),
    HAF_ROLE: "all",
    HAF_DEPLOYMENT_MODE: "self-hosted",
    SELF_HOSTED_OPERATOR_NAME: operatorName,
    SELF_HOSTED_SUPPORT_URL: supportUrl,
    SELF_HOSTED_TERMS_URL: termsUrl,
    SELF_HOSTED_PRIVACY_URL: privacyUrl,
    HAF_PUBLIC_ORIGIN: publicOrigin,
    HAF_STATUS_TOKEN: statusToken,
    HAF_GATEWAY_ENABLED: "false",
    HAF_JOBS_ENABLED: "false",
    HAF_SCHEDULER_ENABLED: "false",
    HAF_MAINTENANCE_MODE: maintenanceMode ? "true" : "false",
    HAF_ALLOW_OBJECT_STORAGE_DISABLED: "true",
    DISCORD_PUBLIC_KEY: signer.publicKeyHex,
    DISCORD_BOT_TOKEN: `rehearsal-dummy-bot-token-${randomBytes(12).toString("hex")}`,
    BOT_USER_ID: botUserId,
    DISCORD_APPLICATION_ID: applicationId,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    BETTER_AUTH_URL: publicOrigin,
    DISCORD_OAUTH_CLIENT_ID: applicationId,
    DISCORD_OAUTH_CLIENT_SECRET: `rehearsal-dummy-oauth-${randomBytes(16).toString("hex")}`,
    COMPONENT_ID_SIGNING_SECRET: randomBytes(32).toString("hex"),
    EVIDENCE_MEDIA_SIGNING_SECRET: randomBytes(32).toString("hex"),
    WEBHOOK_CREDENTIAL_KEY_V1: randomBytes(32).toString("base64"),
    COMMERCE_ENABLED: "false",
    CLOUDFLARED_IMAGE:
      "cloudflare/cloudflared@sha256:e613aadbc2d9511785d2e67a86b0c8ac18dd63a3f9af0d06faf04cbfdcb35f2d",
  };
  return { env, signer };
}

export function validateSelfHostComposeTemplates(repoRoot = process.cwd()) {
  const selfHostDir = join(repoRoot, "infra", "self-host");
  const envExample = readFileSync(join(selfHostDir, ".env.example"), "utf8");
  const compose = readFileSync(join(selfHostDir, "compose.yaml"), "utf8");
  const composeSource = readFileSync(join(selfHostDir, "compose.source.yaml"), "utf8");
  const composeTunnel = readFileSync(join(selfHostDir, "compose.tunnel.yaml"), "utf8");
  const entries = parseEnvTemplate(envExample);

  const missingKeys = REQUIRED_ENV_KEYS.filter((key) => !entries.has(key));
  if (missingKeys.length > 0) {
    throw new Error(`infra/self-host/.env.example is missing keys: ${missingKeys.join(", ")}`);
  }

  for (const key of PLACEHOLDER_ONLY_KEYS) {
    const value = entries.get(key) ?? "";
    if (!PLACEHOLDER_PATTERN.test(value)) {
      throw new Error(
        `infra/self-host/.env.example key ${key} must use an explicit placeholder, never a live secret.`,
      );
    }
  }

  const requiredDefaults = [
    ["HAF_DEPLOYMENT_MODE", "self-hosted"],
    ["HAF_MAINTENANCE_MODE", "true"],
    ["HAF_GATEWAY_ENABLED", "false"],
    ["HAF_JOBS_ENABLED", "false"],
    ["HAF_SCHEDULER_ENABLED", "false"],
    ["PG_ALLOW_INSECURE_DOCKER_NETWORK", "true"],
    ["COMMERCE_ENABLED", "false"],
  ];
  for (const [key, expected] of requiredDefaults) {
    if (entries.get(key) !== expected) {
      throw new Error(
        `infra/self-host/.env.example must default ${key}=${expected} (found ${entries.get(key)}).`,
      );
    }
  }

  const composeChecks = [
    [compose, /127\.0\.0\.1:\$\{HAF_BIND_PORT:-8080\}:8080/, "loopback-only app bind"],
    [compose, /read_only:\s*true/, "read-only app rootfs"],
    [compose, /no-new-privileges:true/, "no-new-privileges hardening"],
    [compose, /cap_drop:\s*\n\s*-\s*ALL/, "dropped Linux capabilities"],
    [compose, /data:\s*\n\s*internal:\s*true/, "internal-only PostgreSQL network"],
    [composeSource, /target:\s*runtime/, "source overlay runtime build target"],
    [composeTunnel, /\/run\/secrets\/tunnel-token:ro/, "read-only tunnel token mount"],
    [composeTunnel, /user:\s*"65532:65532"/, "non-root tunnel UID"],
  ];
  for (const [content, pattern, description] of composeChecks) {
    if (!pattern.test(content)) {
      throw new Error(`Self-host Compose template failed check: ${description}`);
    }
  }

  return { checkedKeys: REQUIRED_ENV_KEYS.length, composeChecks: composeChecks.length };
}

export async function validateDockerComposeConfig(repoRoot = process.cwd()) {
  const versionCheck = spawnSync("docker", ["compose", "version"], { encoding: "utf8" });
  if (versionCheck.status !== 0) {
    return { skipped: true, reason: "docker compose unavailable" };
  }

  const selfHostDir = join(repoRoot, "infra", "self-host");
  const scratch = mkdtempSync(join(tmpdir(), "haf-self-host-compose-"));
  try {
    const { env } = await buildEphemeralSelfHostEnv();
    const envFile = join(scratch, ".env.rehearsal");
    writeFileSync(envFile, serializeEnvFile(env), { mode: 0o600 });

    const combinations = [
      ["compose.yaml"],
      ["compose.yaml", "compose.source.yaml"],
      ["compose.yaml", "compose.tunnel.yaml"],
      ["compose.yaml", "compose.source.yaml", "compose.tunnel.yaml"],
    ];
    for (const files of combinations) {
      const args = [
        "compose",
        "--project-directory",
        selfHostDir,
        "--env-file",
        envFile,
        ...files.flatMap((file) => ["-f", join(selfHostDir, file)]),
        "config",
        "--quiet",
      ];
      const result = spawnSync("docker", args, { encoding: "utf8" });
      if (result.status !== 0) {
        throw new Error(
          `docker compose config failed for ${files.join(" + ")}: ${(result.stderr || result.stdout).trim()}`,
        );
      }
    }
    return { skipped: false, validatedCombinations: combinations.length };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export async function runSelfHostHttpRehearsal({
  baseUrl,
  env,
  signer,
  maintenanceMode,
  expectAdminDocument = false,
  expectPolicyUnavailable = false,
}) {
  const checks = [];

  const live = await fetch(`${baseUrl}/health/live`);
  assertCondition(live.status === 200, `/health/live returned ${live.status}`);
  assertCondition((await live.json()).status === "live", "/health/live payload invalid");
  checks.push("health.live");

  const ready = await fetch(`${baseUrl}/health/ready`);
  assertCondition(ready.status === 200, `/health/ready returned ${ready.status}`);
  const readyBody = await ready.json();
  assertCondition(
    readyBody.status === "ready" && readyBody.checks?.runtime === true,
    `/health/ready payload invalid: ${JSON.stringify(readyBody)}`,
  );
  checks.push("health.ready");

  const unauthStatus = await fetch(`${baseUrl}/internal/status`);
  assertCondition(
    unauthStatus.status === 404,
    `unauthenticated /internal/status returned ${unauthStatus.status}`,
  );
  const wrongTokenStatus = await fetch(`${baseUrl}/internal/status`, {
    headers: { authorization: "Bearer wrong-rehearsal-token" },
  });
  assertCondition(
    wrongTokenStatus.status === 404,
    `wrong-token /internal/status returned ${wrongTokenStatus.status}`,
  );
  const authStatus = await fetch(`${baseUrl}/internal/status`, {
    headers: { authorization: `Bearer ${env.HAF_STATUS_TOKEN}` },
  });
  assertCondition(authStatus.status === 200, `/internal/status returned ${authStatus.status}`);
  const statusBody = await authStatus.json();
  assertCondition(
    statusBody.state === "ready" && statusBody.maintenanceMode === maintenanceMode,
    `unexpected /internal/status payload: ${JSON.stringify(statusBody)}`,
  );
  checks.push("internal.status");

  const home = await fetch(`${baseUrl}/`, { redirect: "manual" });
  assertCondition(home.status === 302, `self-hosted / returned ${home.status}`);
  assertCondition(
    home.headers.get("location") === `${env.BETTER_AUTH_URL}/admin`,
    `self-hosted / redirected to ${home.headers.get("location")}`,
  );
  assertCondition(
    home.headers.get("cache-control") === "no-store",
    "self-hosted / must set cache-control: no-store",
  );
  checks.push("self_hosted.home_redirect");

  const changelog = await fetch(`${baseUrl}/changelog`, { redirect: "manual" });
  assertCondition(changelog.status === 302, `self-hosted /changelog returned ${changelog.status}`);
  assertCondition(
    changelog.headers.get("location") === "https://github.com/rogersau/hafbot/releases",
    `self-hosted /changelog redirected to ${changelog.headers.get("location")}`,
  );
  checks.push("self_hosted.changelog_redirect");

  for (const [policy, target] of [
    ["terms", env.SELF_HOSTED_TERMS_URL],
    ["privacy", env.SELF_HOSTED_PRIVACY_URL],
  ]) {
    const response = await fetch(`${baseUrl}/${policy}`, { redirect: "manual" });
    if (expectPolicyUnavailable) {
      assertCondition(
        response.status === 503,
        `unconfigured /${policy} returned ${response.status}`,
      );
      const html = await response.text();
      assertCondition(
        !html.includes("https://hafbot.xyz") && !html.includes("discord.gg"),
        `unconfigured /${policy} leaked hosted branding`,
      );
    } else {
      assertCondition(response.status === 302, `/${policy} returned ${response.status}`);
      assertCondition(
        response.headers.get("location") === target,
        `/${policy} redirected to ${response.headers.get("location")}`,
      );
    }
  }
  checks.push("self_hosted.policies");

  const msVerify = await fetch(`${baseUrl}/.well-known/microsoft-identity-association.json`);
  assertCondition(
    msVerify.status === 404,
    `unconfigured Microsoft verification returned ${msVerify.status}`,
  );
  checks.push("self_hosted.microsoft_isolated");

  if (expectAdminDocument) {
    const login = await fetch(`${baseUrl}/admin/login`);
    const html = await login.text();
    assertCondition(
      login.ok && html.includes("Sign in with Discord"),
      `/admin/login failed (HTTP ${login.status})`,
    );
    const stylesheet = html.match(/href="(\/admin\/assets\/[^"]+\.css)"/)?.[1];
    assertCondition(Boolean(stylesheet), "missing admin stylesheet link on /admin/login");
    const css = await fetch(new URL(stylesheet, baseUrl));
    assertCondition(css.ok, `admin stylesheet ${stylesheet} returned ${css.status}`);
    checks.push("admin.login_document");
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const pingBody = JSON.stringify({ type: 1 });
  const pingSignature = await signer.sign(timestamp, pingBody);

  if (maintenanceMode) {
    const fencedInteraction = await fetch(`${baseUrl}/interactions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature-ed25519": pingSignature,
        "x-signature-timestamp": timestamp,
      },
      body: pingBody,
    });
    assertCondition(
      fencedInteraction.status === 503 &&
        fencedInteraction.headers.get("x-haf-maintenance") === "read-only",
      `maintenance /interactions was not fenced (HTTP ${fencedInteraction.status})`,
    );
    const fencedAuth = await fetch(`${baseUrl}/api/auth/callback/discord`);
    assertCondition(
      fencedAuth.status === 503 && fencedAuth.headers.get("x-haf-maintenance") === "read-only",
      `maintenance auth callback was not fenced (HTTP ${fencedAuth.status})`,
    );
    checks.push("maintenance.write_fencing");
  } else {
    const badSig = await fetch(`${baseUrl}/interactions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature-ed25519": "00".repeat(64),
        "x-signature-timestamp": timestamp,
      },
      body: pingBody,
    });
    assertCondition(badSig.status === 401, `invalid Ed25519 signature returned ${badSig.status}`);

    const ping = await fetch(`${baseUrl}/interactions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature-ed25519": pingSignature,
        "x-signature-timestamp": timestamp,
      },
      body: pingBody,
    });
    assertCondition(ping.status === 200, `signed PING returned ${ping.status}`);
    assertCondition((await ping.json()).type === 1, "signed PING response type was not 1");
    checks.push("interactions.signed_ping");

    const helpBody = JSON.stringify({
      type: 2,
      id: "rehearsal-help-interaction",
      guild_id: "999888777666555444",
      data: { name: "help" },
    });
    const helpSignature = await signer.sign(timestamp, helpBody);
    const help = await fetch(`${baseUrl}/interactions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature-ed25519": helpSignature,
        "x-signature-timestamp": timestamp,
      },
      body: helpBody,
    });
    assertCondition(help.status === 200, `signed /help returned ${help.status}`);
    const helpPayload = await help.json();
    const content = helpPayload.data?.content ?? "";
    assertCondition(
      helpPayload.type === 4 &&
        helpPayload.data?.flags === 64 &&
        content.includes(`${env.BETTER_AUTH_URL}/admin`) &&
        content.includes(env.SELF_HOSTED_SUPPORT_URL) &&
        !content.includes("https://hafbot.xyz"),
      `unexpected self-hosted /help response: ${JSON.stringify(helpPayload)}`,
    );
    checks.push("interactions.signed_help");

    const install = await fetch(`${baseUrl}/install`, { redirect: "manual" });
    assertCondition(install.status === 302, `/install returned ${install.status}`);
    const installLocation = new URL(install.headers.get("location") ?? "https://invalid.example");
    assertCondition(
      installLocation.origin + installLocation.pathname ===
        "https://discord.com/oauth2/authorize" &&
        installLocation.searchParams.get("client_id") === env.DISCORD_APPLICATION_ID,
      `unexpected /install redirect: ${installLocation.href}`,
    );
    checks.push("self_hosted.install_redirect");

    const missing = await fetch(`${baseUrl}/not-a-real-route`);
    assertCondition(missing.status === 404, `unknown route returned ${missing.status}`);
    checks.push("http.not_found");
  }

  return checks;
}

export async function runDockerSelfHostRehearsal(image, repoRoot = process.cwd()) {
  const selfHostDir = join(repoRoot, "infra", "self-host");
  const composeFile = join(selfHostDir, "compose.yaml");
  const projectName = `haf-self-host-rehearsal-${process.pid}`;
  const scratch = mkdtempSync(join(tmpdir(), "haf-self-host-docker-"));
  const envFile = join(scratch, ".env.rehearsal");
  const { env, signer } = await buildEphemeralSelfHostEnv({
    image,
    maintenanceMode: true,
    bindPort: "0",
  });
  // Allow object storage to stay disabled strictly during secret-free rehearsal.
  const rehearsalOverlay = join(scratch, "compose.rehearsal.yaml");
  writeFileSync(
    rehearsalOverlay,
    [
      "services:",
      "  app:",
      "    environment:",
      '      HAF_ALLOW_OBJECT_STORAGE_DISABLED: "true"',
      "    ports: !override",
      '      - "127.0.0.1::8080"',
      "  postgres:",
      "    volumes: !override []",
      "    tmpfs:",
      "      - /var/lib/postgresql/data:rw,noexec,nosuid,size=512m",
    ].join("\n") + "\n",
  );

  const composeArgs = (extra) => [
    "compose",
    "--project-name",
    projectName,
    "--project-directory",
    selfHostDir,
    "--env-file",
    envFile,
    "-f",
    composeFile,
    "-f",
    rehearsalOverlay,
    ...extra,
  ];

  try {
    writeFileSync(envFile, serializeEnvFile(env), { mode: 0o600 });
    runDocker(composeArgs(["up", "-d", "--wait"]));
    const bringUpBase = resolveComposeAppUrl(composeArgs);
    await waitForReady(bringUpBase, 30_000);
    const bringUpChecks = await runSelfHostHttpRehearsal({
      baseUrl: bringUpBase,
      env,
      signer,
      maintenanceMode: true,
      expectAdminDocument: true,
    });

    const liveEnv = { ...env, HAF_MAINTENANCE_MODE: "false" };
    writeFileSync(envFile, serializeEnvFile(liveEnv), { mode: 0o600 });
    runDocker(composeArgs(["up", "-d", "--force-recreate", "--wait", "app"]));
    const liveBase = resolveComposeAppUrl(composeArgs);
    await waitForReady(liveBase, 30_000);
    const liveChecks = await runSelfHostHttpRehearsal({
      baseUrl: liveBase,
      env: liveEnv,
      signer,
      maintenanceMode: false,
      expectAdminDocument: true,
    });

    const appId = runDocker(composeArgs(["ps", "-q", "app"])).trim();
    const security = runDocker([
      "inspect",
      appId,
      "--format",
      "{{.Config.User}}|{{.HostConfig.ReadonlyRootfs}}|{{.HostConfig.SecurityOpt}}",
    ]).trim();
    assertCondition(
      security.startsWith("node|true|") && security.includes("no-new-privileges:true"),
      `unexpected container hardening: ${security}`,
    );

    return { bringUpChecks, liveChecks };
  } finally {
    spawnSync("docker", composeArgs(["down", "-v", "--remove-orphans"]), { stdio: "ignore" });
    rmSync(scratch, { recursive: true, force: true });
  }
}

function resolveComposeAppUrl(composeArgs) {
  const output = runDocker(composeArgs(["port", "app", "8080"])).trim();
  const port = Number(output.slice(output.lastIndexOf(":") + 1));
  if (!Number.isSafeInteger(port) || port < 1) {
    throw new Error(`Could not determine published app port from "${output}".`);
  }
  return `http://127.0.0.1:${port}`;
}

async function waitForReady(baseUrl, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/health/ready`);
      if (response.status === 200) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error("Self-hosted rehearsal app did not become ready before timeout.", {
    cause: lastError,
  });
}

function serializeEnvFile(env) {
  return (
    Object.entries(env)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n") + "\n"
  );
}

function runDocker(args) {
  const result = spawnSync("docker", args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`docker ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout;
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const args = process.argv.slice(2);
  const dockerIndex = args.indexOf("--docker");
  const dockerImage = dockerIndex >= 0 ? args[dockerIndex + 1] : undefined;
  const skipComposeConfig = args.includes("--skip-compose-config");
  const templateOnly = args.includes("--templates-only");

  if (dockerIndex >= 0 && !dockerImage) {
    throw new Error(
      "Usage: node scripts/self-host-rehearsal.mjs [--docker <image>] [--templates-only]",
    );
  }

  const templateSummary = validateSelfHostComposeTemplates();
  console.info(
    `[self-host-rehearsal] Template contract passed (${templateSummary.checkedKeys} env keys, ${templateSummary.composeChecks} Compose hardening checks).`,
  );

  if (!skipComposeConfig) {
    const composeResult = await validateDockerComposeConfig();
    if (composeResult.skipped) {
      console.info(`[self-host-rehearsal] Compose config check skipped (${composeResult.reason}).`);
    } else {
      console.info(
        `[self-host-rehearsal] docker compose config passed (${composeResult.validatedCombinations} overlay combinations).`,
      );
    }
  }

  if (dockerImage) {
    const dockerResult = await runDockerSelfHostRehearsal(dockerImage);
    console.info(
      `[self-host-rehearsal] Container Compose rehearsal passed (bring-up: ${dockerResult.bringUpChecks.join(", ")}; live: ${dockerResult.liveChecks.join(", ")}).`,
    );
    return;
  }

  if (templateOnly) return;

  const compiledTest = resolve("dist-tests/test/self-host-rehearsal.test.js");
  const testRun = spawnSync(process.execPath, ["--test", compiledTest], { stdio: "inherit" });
  if (testRun.error) throw testRun.error;
  if (testRun.status !== 0) process.exit(testRun.status ?? 1);
  console.info("[self-host-rehearsal] Secret-free self-hosting rehearsal passed.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
