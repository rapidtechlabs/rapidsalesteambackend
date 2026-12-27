import { PrismaClient } from "@prisma/client";
import { env } from "./env";
import { logger } from "./logger";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      env.NODE_ENV === "development"
        ? [
            { emit: "event", level: "error" },
            { emit: "event", level: "warn" },
          ]
        : [{ emit: "event", level: "error" }],
  });

if (env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

let connected = false;

export async function connectDatabase(): Promise<PrismaClient> {
  await prisma.$connect();
  connected = true;
  logger.info("MySQL database connected successfully via Prisma");
  return prisma;
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  connected = false;
  logger.info("MySQL database disconnected gracefully");
}

export async function isDatabaseHealthy(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
