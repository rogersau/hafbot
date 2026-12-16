import type { ConfigurationFeatureKey } from "./index";
import { isRecord } from "../unknown-parse";
import {
  decodeBase64Url,
  encodeBase64Url,
  hmacSha256,
  timingSafeEqual,
} from "../security/crypto-utils";

export interface ConfigurationRestoreTokenPayload {
  version: 1;
  guildId: string;
  feature: ConfigurationFeatureKey;
  resourceKey: string;
  targetRevisionId: string;
  currentHeadId: string;
  currentSnapshotHash: string;
  targetSnapshotHash: string;
  entitlementTier: string;
  expiresAtMs: number;
  nonce: string;
}

export async function signConfigurationRestoreToken(
  payload: ConfigurationRestoreTokenPayload,
  secret: string,
): Promise<string> {
  assertSigningSecret(secret);
  const encodedPayload = encodeBase64Url(Buffer.from(JSON.stringify(payload), "utf8"));
  const signature = hmacSha256(secret, encodedPayload);
  return `${encodedPayload}.${encodeBase64Url(signature)}`;
}

export async function verifyConfigurationRestoreToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): Promise<ConfigurationRestoreTokenPayload> {
  assertSigningSecret(secret);
  const [encodedPayload, encodedSignature, extra] = token.split(".");
  if (!encodedPayload || !encodedSignature || extra !== undefined) {
    throw new Error("restore_preview_invalid");
  }
  const expected = hmacSha256(secret, encodedPayload);
  let supplied: Uint8Array;
  try {
    supplied = decodeBase64Url(encodedSignature);
  } catch {
    throw new Error("restore_preview_invalid");
  }
  if (!timingSafeEqual(expected, supplied)) throw new Error("restore_preview_invalid");

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedPayload)));
  } catch {
    throw new Error("restore_preview_invalid");
  }
  if (!isRestorePayload(payload)) throw new Error("restore_preview_invalid");
  if (payload.expiresAtMs <= nowMs) throw new Error("restore_preview_expired");
  return payload;
}

function assertSigningSecret(secret: string): void {
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("Configuration revision restore signing secret must be at least 32 bytes.");
  }
}

function isRestorePayload(value: unknown): value is ConfigurationRestoreTokenPayload {
  if (!isRecord(value)) return false;
  const payload = value;
  return (
    payload.version === 1 &&
    typeof payload.guildId === "string" &&
    isFeature(payload.feature) &&
    typeof payload.resourceKey === "string" &&
    typeof payload.targetRevisionId === "string" &&
    typeof payload.currentHeadId === "string" &&
    typeof payload.currentSnapshotHash === "string" &&
    typeof payload.targetSnapshotHash === "string" &&
    typeof payload.entitlementTier === "string" &&
    typeof payload.expiresAtMs === "number" &&
    Number.isSafeInteger(payload.expiresAtMs) &&
    typeof payload.nonce === "string"
  );
}

function isFeature(value: unknown): value is ConfigurationFeatureKey {
  return (
    value === "tickets" ||
    value === "webhook-proxy" ||
    value === "mention-protection" ||
    value === "bot-defense" ||
    value === "member-verification" ||
    value === "guild-audit-log"
  );
}
