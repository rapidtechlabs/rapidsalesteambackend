import type { MessageLog } from "@prisma/client";
import { Queue } from "bullmq";
import { DateTime } from "luxon";
import { prisma } from "../config/database";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { createBullMqConnection } from "../config/redis";
import { asNumberArray } from "../db/mappers";
import { computeNextBusinessWindow } from "../utils/compliance";

export const OUTREACH_QUEUE_NAME = "outreach-dispatch";

export interface OutreachJobData {
  messageLogId: string;
}

let outreachQueue: Queue<OutreachJobData> | null = null;

export function getOutreachQueue(): Queue<OutreachJobData> {
  if (!outreachQueue) {
    outreachQueue = new Queue<OutreachJobData>(OUTREACH_QUEUE_NAME, {
      connection: createBullMqConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 60_000,
        },
        removeOnComplete: { age: 60 * 60 * 24 * 7, count: 5000 },
        removeOnFail: { age: 60 * 60 * 24 * 14, count: 2000 },
      },
    });
  }
  return outreachQueue;
}

export async function closeOutreachQueue(): Promise<void> {
  if (outreachQueue) {
    await outreachQueue.close();
    outreachQueue = null;
  }
}

export async function scheduleMessageInBusinessHours(
  messageLog: MessageLog,
  options?: { baseDate?: Date; forceNextDay?: boolean }
): Promise<{ jobId: string; scheduledFor: Date }> {
  const [lead, campaign] = await Promise.all([
    prisma.lead.findUnique({ where: { id: messageLog.leadId } }),
    prisma.campaign.findUnique({ where: { id: messageLog.campaignId } }),
  ]);

  if (!lead) {
    throw new Error(`Lead not found for messageLog ${messageLog.id}`);
  }

  const startHour = campaign?.businessHourStart ?? env.BUSINESS_HOUR_START;
  const endHour = campaign?.businessHourEnd ?? env.BUSINESS_HOUR_END;
  const allowWeekends = campaign?.allowWeekends ?? env.ALLOW_WEEKEND_SENDING;

  const configuredDays = asNumberArray(campaign?.followupDays);
  const followupDays =
    configuredDays.length >= 3
      ? configuredDays
      : [0, env.FOLLOWUP_DELAY_STEP_1_DAYS, env.FOLLOWUP_DELAY_STEP_2_DAYS];

  const dayOffset =
    messageLog.sequenceStep >= 99
      ? 0
      : (followupDays[messageLog.sequenceStep] ?? 0);

  let anchor = DateTime.fromJSDate(options?.baseDate ?? new Date(), {
    zone: lead.timezone,
  });

  if (options?.forceNextDay) {
    anchor = anchor.plus({ days: 1 }).set({
      hour: startHour,
      minute: Math.floor(Math.random() * 20),
      second: 0,
      millisecond: 0,
    });
  } else if (dayOffset > 0) {
    anchor = anchor.plus({ days: dayOffset });
  }

  const scheduledFor =
    messageLog.sequenceStep >= 99
      ? new Date(Date.now() + 5_000)
      : computeNextBusinessWindow(lead.timezone, {
          fromDate: anchor.toJSDate(),
          startHour,
          endHour,
          allowWeekends,
        });

  const delayMs = Math.max(0, scheduledFor.getTime() - Date.now());
  const queue = getOutreachQueue();
  const jobId = `msg-${messageLog.id}-${Date.now()}`;

  await queue.add(
    "dispatch-message",
    { messageLogId: messageLog.id },
    { jobId, delay: delayMs }
  );

  await prisma.messageLog.update({
    where: { id: messageLog.id },
    data: {
      status: "SCHEDULED",
      scheduledFor,
      bullJobId: jobId,
      complianceTimezone: lead.timezone,
    },
  });

  if (messageLog.sequenceStep < 99) {
    await prisma.lead.update({
      where: { id: lead.id },
      data: {
        status: lead.status === "DRAFT_READY" ? "QUEUED" : lead.status,
        nextFollowupAt: scheduledFor,
      },
    });
  }

  logger.info(
    {
      messageLogId: messageLog.id,
      jobId,
      channel: messageLog.channel,
      timezone: lead.timezone,
      scheduledFor: scheduledFor.toISOString(),
      delayMinutes: Math.round(delayMs / 60000),
    },
    "Scheduled outreach message inside local business window"
  );

  return { jobId, scheduledFor };
}

export async function cancelPendingOutreachForLead(leadId: string): Promise<number> {
  const pending = await prisma.messageLog.findMany({
    where: {
      leadId,
      direction: "OUTBOUND",
      sequenceStep: { lt: 99 },
      status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SCHEDULED"] },
    },
    select: { id: true, bullJobId: true },
  });

  if (pending.length === 0) return 0;

  const queue = getOutreachQueue();
  for (const msg of pending) {
    if (msg.bullJobId) {
      try {
        const job = await queue.getJob(msg.bullJobId);
        if (job) await job.remove();
      } catch (err) {
        logger.debug({ jobId: msg.bullJobId, err }, "Could not remove BullMQ job");
      }
    }
  }

  const res = await prisma.messageLog.updateMany({
    where: { id: { in: pending.map((p) => p.id) } },
    data: { status: "CANCELLED" },
  });

  logger.info(
    { leadId, cancelledCount: res.count },
    "Cancelled pending outbound follow-ups for lead"
  );

  return res.count;
}
