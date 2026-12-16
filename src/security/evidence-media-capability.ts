import { decodeBase64Url, encodeBase64Url, hmacSha256, timingSafeEqual } from "./crypto-utils";

const PURPOSE = "hafbot:evidence-media:v1";
const MAX_FUTURE_SECONDS = 15 * 60;
const CLOCK_SKEW_SECONDS = 30;

export interface EvidenceMediaClaims {
  version: 1;
  guildId: string;
  recordId: string;
  imageId: string;
  expiresAtSeconds: number;
}

export type CapabilityFailureReason =
  | "malformed"
  | "unsupported_version"
  | "expired"
  | "future_expiry"
  | "invalid_signature";

export interface EvidenceMediaCapability {
  issue(claims: Omit<EvidenceMediaClaims, "version">): Promise<string>;
  verify(
    token: string,
    expected: Omit<EvidenceMediaClaims, "version" | "expiresAtSeconds">,
  ): Promise<
    { ok: true; expiresAtSeconds: number } | { ok: false; reason: CapabilityFailureReason }
  >;
}

export function createEvidenceMediaCapability(
  secret: string,
  options: { now?: () => number } = {},
): EvidenceMediaCapability {
  if (!secret.trim()) throw new Error("EVIDENCE_MEDIA_SIGNING_SECRET must be configured");
  const now = options.now ?? (() => Date.now());

  function signature(input: string): Uint8Array {
    return hmacSha256(secret, input);
  }

  return {
    async issue(claims) {
      validateClaimPart(claims.guildId);
      validateClaimPart(claims.recordId);
      validateClaimPart(claims.imageId);
      const expiresAtSeconds = Math.trunc(claims.expiresAtSeconds);
      const input = canonicalInput({ ...claims, expiresAtSeconds });
      return `v1.${expiresAtSeconds}.${encodeBase64Url(signature(input))}`;
    },

    async verify(token, expected) {
      const parts = token.split(".");
      if (parts.length !== 3) return { ok: false, reason: "malformed" };
      if (parts[0] !== "v1") return { ok: false, reason: "unsupported_version" };
      if (!/^\d{1,12}$/.test(parts[1] ?? "")) return { ok: false, reason: "malformed" };
      const expiresAtSeconds = Number(parts[1]);
      const nowSeconds = Math.floor(now() / 1000);
      if (expiresAtSeconds < nowSeconds - CLOCK_SKEW_SECONDS)
        return { ok: false, reason: "expired" };
      if (expiresAtSeconds > nowSeconds + MAX_FUTURE_SECONDS)
        return { ok: false, reason: "future_expiry" };
      let supplied: Uint8Array;
      try {
        supplied = decodeBase64Url(parts[2] ?? "");
      } catch {
        return { ok: false, reason: "malformed" };
      }
      const wanted = signature(canonicalInput({ ...expected, expiresAtSeconds }));
      if (!timingSafeEqual(wanted, supplied)) return { ok: false, reason: "invalid_signature" };
      return { ok: true, expiresAtSeconds };
    },
  };
}

function canonicalInput(claims: Omit<EvidenceMediaClaims, "version">): string {
  return [
    PURPOSE,
    "1",
    claims.guildId,
    claims.recordId,
    claims.imageId,
    String(claims.expiresAtSeconds),
  ].join("\n");
}

function validateClaimPart(value: string): void {
  if (!value || containsControlCharacter(value))
    throw new Error("Invalid evidence media capability claim");
}

function containsControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });
}
