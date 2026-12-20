import { createHash, randomBytes } from "node:crypto";

// The prefix lets people and secret scanners recognise a leaked key.
const PREFIX = "ssk_";
const KEY_PATTERN = /^ssk_[A-Za-z0-9_-]{43}$/;

/** 256 random bits, so a plain SHA-256 is safe to store: there is nothing to guess. */
export function generateMcpKey() {
  return PREFIX + randomBytes(32).toString("base64url");
}

export function hashMcpKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

/** Reads `Authorization: Bearer <key>`. Anything not shaped like a key is null. */
export function readBearerKey(header: string | null) {
  const key = /^Bearer +(\S+) *$/i.exec(header ?? "")?.[1];
  return key && KEY_PATTERN.test(key) ? key : null;
}
