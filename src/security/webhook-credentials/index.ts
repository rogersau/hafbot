import { isRecord } from "../../unknown-parse";
import { decodeBase64, decodeBase64Url, encodeBase64Url, encodeHex, sha256 } from "../crypto-utils";

export type PlaintextWebhookUrl = string & { readonly __plaintextWebhookUrl: unique symbol };

export type WebhookCredentialOwner =
  | { kind: "proxy_destination"; guildId: string; publicId: string; destinationId: string }
  | { kind: "ban_lookup_notification"; guildId: string; publicId: string }
  | { kind: "suggestion_reply"; guildId: string; publicId: string }
  | { kind: "server_levels_webhook"; guildId: string; publicId: string }
  | { kind: "server_levels_data_api"; guildId: string; publicId: string };

export interface WebhookCredentialReference {
  credentialId: string;
  provider: "discord";
  fingerprint: string;
  maskedDisplay: string;
}

export interface MaskedWebhookCredential extends WebhookCredentialReference {
  configured: true;
}

export interface StoredCredentialEnvelopeV1 {
  version: 1;
  keyVersion: 1 | 2;
  nonce: string;
  ciphertext: string;
}

export interface ParsedDiscordWebhookCredential {
  canonicalUrl: PlaintextWebhookUrl;
  webhookId: string;
  token: string;
  maskedDisplay: string;
  fingerprint: string;
}

const APPROVED_HOSTS = new Set([
  "discord.com",
  "canary.discord.com",
  "ptb.discord.com",
  "discordapp.com",
]);
const TOKEN = /^[A-Za-z0-9_-]{1,256}$/;

export async function parseDiscordWebhookCredential(
  input: string,
): Promise<ParsedDiscordWebhookCredential> {
  if (input !== input.trim() || containsControlCharacter(input) || /%2f/i.test(input))
    throw new Error("Invalid Discord webhook URL");
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Invalid Discord webhook URL");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid Discord webhook URL");
  const host = url.hostname.toLowerCase();
  if (!APPROVED_HOSTS.has(host)) throw new Error("Unsupported Discord webhook host");
  if (url.pathname.includes("//") || url.pathname.endsWith("/"))
    throw new Error("Invalid Discord webhook path");
  const segments = url.pathname.split("/");
  if (segments.length !== 5 || segments[1] !== "api" || segments[2] !== "webhooks")
    throw new Error("Invalid Discord webhook path");
  const webhookId = segments[3] ?? "";
  const token = segments[4] ?? "";
  if (!/^\d{6,32}$/.test(webhookId) || !TOKEN.test(token))
    throw new Error("Invalid Discord webhook credential");
  const canonicalUrl =
    `https://discord.com/api/webhooks/${webhookId}/${token}` as PlaintextWebhookUrl;
  const fingerprint = encodeHex(sha256(canonicalUrl));
  return {
    canonicalUrl,
    webhookId,
    token,
    fingerprint,
    maskedDisplay: `discord.com/api/webhooks/••••${webhookId.slice(-6)}/••••••••`,
  };
}

export interface WebhookCredentialKeyRing {
  activeWriteVersion: 1 | 2;
  keys: Partial<Record<1 | 2, CryptoKey>>;
}

export async function createWebhookCredentialKeyRing(input: {
  keyV1: string;
  keyV2?: string;
  activeWriteVersion?: 1 | 2;
}): Promise<WebhookCredentialKeyRing> {
  const keys: Partial<Record<1 | 2, CryptoKey>> = { 1: await importAesKey(input.keyV1) };
  if (input.keyV2) keys[2] = await importAesKey(input.keyV2);
  const activeWriteVersion = input.activeWriteVersion ?? 1;
  if (!keys[activeWriteVersion])
    throw new Error(`Webhook credential key V${activeWriteVersion} is unavailable`);
  return { activeWriteVersion, keys };
}

export async function encryptWebhookCredential(input: {
  plaintext: PlaintextWebhookUrl;
  credentialId: string;
  owner: WebhookCredentialOwner;
  keyRing: WebhookCredentialKeyRing;
}): Promise<StoredCredentialEnvelopeV1> {
  return encryptCredential(input);
}

async function encryptCredential(input: {
  plaintext: string;
  credentialId: string;
  owner: WebhookCredentialOwner;
  keyRing: WebhookCredentialKeyRing;
}): Promise<StoredCredentialEnvelopeV1> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const keyVersion = input.keyRing.activeWriteVersion;
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: asArrayBuffer(nonce),
      additionalData: asArrayBuffer(credentialAad(input.credentialId, input.owner)),
    },
    input.keyRing.keys[keyVersion]!,
    new TextEncoder().encode(input.plaintext),
  );
  return {
    version: 1,
    keyVersion,
    nonce: encodeBase64Url(nonce),
    ciphertext: encodeBase64Url(new Uint8Array(ciphertext)),
  };
}

export async function decryptWebhookCredential(input: {
  envelope: StoredCredentialEnvelopeV1;
  credentialId: string;
  owner: WebhookCredentialOwner;
  keyRing: WebhookCredentialKeyRing;
}): Promise<PlaintextWebhookUrl> {
  return (await decryptCredential(input)) as PlaintextWebhookUrl;
}

async function decryptCredential(input: {
  envelope: StoredCredentialEnvelopeV1;
  credentialId: string;
  owner: WebhookCredentialOwner;
  keyRing: WebhookCredentialKeyRing;
}): Promise<string> {
  if (input.envelope.version !== 1) throw new Error("Unsupported webhook credential envelope");
  const key = input.keyRing.keys[input.envelope.keyVersion];
  if (!key) throw new Error("Webhook credential key version unavailable");
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: asArrayBuffer(decodeBase64Url(input.envelope.nonce)),
      additionalData: asArrayBuffer(credentialAad(input.credentialId, input.owner)),
    },
    key,
    asArrayBuffer(decodeBase64Url(input.envelope.ciphertext)),
  );
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(plaintext);
}

export function redactWebhookSecrets<T>(value: T): T {
  return redactValue(value, new WeakSet()) as T;
}

const WEBHOOK_URL =
  /https:\/\/(?:canary\.|ptb\.)?(?:discord(?:app)?\.com)\/api\/webhooks\/(\d+)\/([A-Za-z0-9_-]+)/gi;
function redactValue(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === "string")
    return value
      .replace(WEBHOOK_URL, "https://discord.com/api/webhooks/$1/[REDACTED_WEBHOOK_TOKEN]")
      .replace(/\bBearer\s+[^\s]+/gi, "Bearer [REDACTED]")
      .replace(
        /\b(token|secret|password|authorization|api[-_]?key|cookie|session|oauth)\s*[:=]\s*[^\s,}]+/gi,
        "$1=[REDACTED]",
      )
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED_JWT]");
  if (value instanceof Error) {
    const copy = new Error(redactValue(value.message, seen) as string);
    copy.name = value.name;
    if (value.stack) copy.stack = redactValue(value.stack, seen) as string;
    if (value.cause) copy.cause = redactValue(value.cause, seen);
    return copy;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return value;
    seen.add(value);
    return value.map((item) => redactValue(item, seen));
  }
  if (!isRecord(value) || seen.has(value)) return value;
  seen.add(value);
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) ? "[REDACTED]" : redactValue(item, seen),
    ]),
  );
}

const SENSITIVE_KEY =
  /authorization|cookie|set-cookie|password|passwd|secret|api[-_]?key|access[-_]?token|refresh[-_]?token|session|dsn|webhook|body/i;

function credentialAad(credentialId: string, owner: WebhookCredentialOwner): Uint8Array {
  const context = "hafbot:webhook-credential:v1";
  const provider = "discord";
  return new TextEncoder().encode(
    [
      context,
      credentialId,
      owner.guildId,
      owner.kind,
      owner.publicId,
      owner.kind === "proxy_destination" ? owner.destinationId : "",
      provider,
    ].join("\n"),
  );
}
async function importAesKey(value: string): Promise<CryptoKey> {
  const bytes = decodeBase64(value);
  if (bytes.byteLength !== 32)
    throw new Error("Webhook credential keys must decode to exactly 32 bytes");
  return crypto.subtle.importKey("raw", asArrayBuffer(bytes), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}
function containsControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });
}
