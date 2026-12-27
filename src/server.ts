import { createApp } from "./app";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { closeRedis, getRedisClient } from "./config/redis";

async function bootstrap(): Promise<void> {
  await connectDatabase();
  getRedisClient();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, mode: env.MODE, company: env.COMPANY_NAME },
      "RapidTech Labs AI Sales Agent API started"
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down gracefully...");
    server.close(async () => {
      await Promise.allSettled([disconnectDatabase(), closeRedis()]);
      process.exit(0);
    });
    setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10000).unref();
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, "Failed to start backend server");
  process.exit(1);
});
