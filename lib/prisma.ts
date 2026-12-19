import { PrismaClient } from "@prisma/client";
import { validateDatabaseTlsUrl } from "./security/deployment";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export function getPrismaClient(): PrismaClient | null {
  const rawUrl = process.env.DATABASE_URL?.trim();
  if (!rawUrl) return null;

  const tlsCheck = validateDatabaseTlsUrl(rawUrl);
  if (!tlsCheck.ok) {
    console.error(`[security] Rejected DATABASE_URL: ${tlsCheck.reason}`);
    return null;
  }

  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return globalForPrisma.prisma;
}
