import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { isDatabaseHealthy } from "./config/database";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { isRedisHealthy } from "./config/redis";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import approvalsRouter from "./routes/approvals.routes";
import campaignsRouter from "./routes/campaigns.routes";
import complianceRouter from "./routes/compliance.routes";
import conversationsRouter from "./routes/conversations.routes";
import dndRouter from "./routes/dnd.routes";
import finderRouter from "./routes/finder.routes";
import leadGenRouter from "./routes/leadGen.routes";
import leadsRouter from "./routes/leads.routes";
import researchRouter from "./routes/research.routes";
import webhooksRouter from "./routes/webhooks.routes";

export function createApp(): express.Application {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_ORIGIN.split(",").map((s) => s.trim()),
      credentials: true,
    })
  );

  // Preserve raw body for webhook HMAC signature verification (Meta WhatsApp, Resend)
  app.use(
    express.json({
      limit: "2mb",
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  app.use(
    pinoHttp({
      logger,
      autoLogging: {
        ignore: (req) => req.url === "/health",
      },
    })
  );

  app.use(
    "/api/",
    rateLimit({
      windowMs: 60 * 1000,
      max: 240,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  // Health & readiness probe
  app.get("/health", async (_req, res) => {
    const [mysqlOk, redisOk] = await Promise.all([
      isDatabaseHealthy(),
      isRedisHealthy(),
    ]);
    const ok = mysqlOk && redisOk;
    res.status(ok ? 200 : 503).json({
      status: ok ? "ok" : "degraded",
      service: "rapidtech-sales-agent",
      mode: env.MODE,
      checks: {
        mysql: mysqlOk ? "up" : "down",
        redis: redisOk ? "up" : "down",
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Full API v1 Routes
  app.use("/api/v1/campaigns", campaignsRouter);
  app.use("/api/v1/leads", leadsRouter);
  app.use("/api/v1/dnd", dndRouter);
  app.use("/api/v1/finder", finderRouter);
  app.use("/api/v1/lead-gen", leadGenRouter);
  app.use("/api/v1/research", researchRouter);
  app.use("/api/v1/approvals", approvalsRouter);
  app.use("/api/v1/conversations", conversationsRouter);
  app.use("/api/v1/webhooks", webhooksRouter);
  app.use("/api/v1/compliance", complianceRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
