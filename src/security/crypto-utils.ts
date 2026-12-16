import { createHash, createHmac, timingSafeEqual as nodeTimingSafeEqual } from "node:crypto";

/**
 * Shared Node.js crypto helpers for signed tokens and stored credentials.
 *
 * Encodings preserve the historical wire formats exactly: base64url without
 * padding for token/envelope fields, and standard base64 for configured
 * 32-byte webhook credential keys.
 */
export function encodeBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

export function decodeBase64Url(value: string): Uint8Array {
  // Buffer's base64url decoder silently ignores invalid characters, so reject
  // anything outside the unpadded alphabet first (matching the previous
  // strict atob-based decoders).
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid base64url");
  return new Uint8Array(Buffer.from(value, "base64url"));
}

export function decodeBase64(value: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error("invalid base64");
  return new Uint8Array(Buffer.from(value, "base64"));
}

export function hmacSha256(secret: string | Uint8Array, input: string | Uint8Array): Uint8Array {
  return new Uint8Array(createHmac("sha256", secret).update(input).digest());
}

export function sha256(input: string | Uint8Array): Uint8Array {
  return new Uint8Array(createHash("sha256").update(input).digest());
}

export function encodeHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  return nodeTimingSafeEqual(left, right);
}
