import { Worker } from "bullmq";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { closeRedis, createBullMqConnection } from "./config/redis";
import {
  closeOutreachQueue,
  OUTREACH_QUEUE_NAME,
  type OutreachJobData,
} from "./queues/outreach.queue";
import { ImapReplyPollerService } from "./services/outreach/imapReplyPoller.service";
import { OutreachDispatcherService } from "./services/outreach/outreachDispatcher.service";

async function startWorker(): Promise<void> {
  await connectDatabase();

  const dispatcher = new OutreachDispatcherService();
  const imapPoller = new ImapReplyPollerService();
  imapPoller.start();

  const worker = new Worker<OutreachJobData>(
    OUTREACH_QUEUE_NAME,
    async (job) => {
      logger.info(
        { jobId: job.id, messageLogId: job.data.messageLogId, attempt: job.attemptsMade + 1 },
        "Processing outreach dispatch job"
      );
      await dispatcher.dispatchMessageById(job.data.messageLogId);
    },
    {
      connection: createBullMqConnection(),
      concurrency: 5,
      limiter: {
        max: 20,
        duration: 60_000, // max 20 dispatches/min globally to protect deliverability
      },
    }
  );

  worker.on("completed", (job) => {
    logger.info({ jobId: job.id }, "Outreach dispatch job completed");
  });

  worker.on("failed", (job, err) => {
    logger.error(
      { jobId: job?.id, messageLogId: job?.data?.messageLogId, err },
      "Outreach dispatch job failed"
    );
  });

  logger.info(
    { queue: OUTREACH_QUEUE_NAME, mode: env.MODE },
    "RapidTech Labs BullMQ outreach worker started"
  );

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down BullMQ worker gracefully...");
    imapPoller.stop();
    await worker.close();
    await Promise.allSettled([
      closeOutreachQueue(),
      disconnectDatabase(),
      closeRedis(),
    ]);
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

startWorker().catch((err) => {
  logger.fatal({ err }, "Failed to start BullMQ worker");
  process.exit(1);
});
