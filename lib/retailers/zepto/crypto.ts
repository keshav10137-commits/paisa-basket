import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { ZeptoIntegrationError } from "./errors";

const ALGO = "aes-256-gcm";
const IV_BYTES = 12;

function resolveEncryptionKey(): Buffer {
  const raw = process.env.ZEPTO_TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new ZeptoIntegrationError(
      "CONFIG_ERROR",
      "Server token encryption key (ZEPTO_TOKEN_ENCRYPTION_KEY) is not configured. Zepto OAuth tokens cannot be persisted safely.",
      503,
    );
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  if (raw.length < 16) {
    throw new ZeptoIntegrationError(
      "CONFIG_ERROR",
      "ZEPTO_TOKEN_ENCRYPTION_KEY must be at least 32 bytes (64 hex characters).",
      503,
    );
  }
  return createHash("sha256").update(raw, "utf8").digest();
}

export function hasTokenEncryptionKey(): boolean {
  const raw = process.env.ZEPTO_TOKEN_ENCRYPTION_KEY?.trim();
  return Boolean(raw && raw.length >= 16);
}

export function encryptSecret(plaintext: string): string {
  const key = resolveEncryptionKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new ZeptoIntegrationError("AUTH_FAILED", "Stored Zepto credential format is invalid.", 401);
  }
  const key = resolveEncryptionKey();
  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  try {
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    throw new ZeptoIntegrationError(
      "AUTH_EXPIRED",
      "Stored Zepto credentials could not be decrypted. Please reconnect your Zepto account.",
      401,
    );
  }
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(48).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function generateOAuthState(): string {
  return randomBytes(24).toString("base64url");
}
