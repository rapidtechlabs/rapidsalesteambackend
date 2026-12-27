import Redis from "ioredis";
import { env } from "./env";
import { logger } from "./logger";

let sharedRedis: Redis | null = null;

/**
 * Returns a shared Redis client for caching, daily inbox cap counters, and health checks.
 */
export function getRedisClient(): Redis {
  if (sharedRedis) return sharedRedis;

  sharedRedis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy(times) {
      return Math.min(times * 200, 3000);
    },
  });

  sharedRedis.on("connect", () => logger.info("Redis client connected"));
  sharedRedis.on("error", (err) => logger.error({ err }, "Redis client error"));

  return sharedRedis;
}

/**
 * Creates a dedicated Redis connection configured strictly for BullMQ queues & workers.
 * BullMQ requires `maxRetriesPerRequest: null`.
 */
export function createBullMqConnection(): Redis {
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    retryStrategy(times) {
      return Math.min(times * 250, 5000);
    },
  });
}

export async function isRedisHealthy(): Promise<boolean> {
  try {
    const client = getRedisClient();
    const pong = await client.ping();
    return pong === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  if (sharedRedis) {
    await sharedRedis.quit();
    sharedRedis = null;
    logger.info("Redis client disconnected gracefully");
  }
}
