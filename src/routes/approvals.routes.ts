import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/database";
import { mapMessageLog } from "../db/mappers";
import { requireAdminAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { validateBody } from "../middleware/validate";
import { scheduleMessageInBusinessHours } from "../queues/outreach.queue";
import { EmailService } from "../services/outreach/email.service";
import { getInboxQuotaStatus } from "../services/outreach/inboxRotator.service";
import { getWhatsAppQuotaStatus } from "../services/outreach/whatsapp.service";

const router = Router();
const emailService = new EmailService();
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ApproveDraftSchema = z.object({
  subject: z.string().min(2).max(300).optional(),
  bodyText: z.string().min(10).max(4000).optional(),
  approvedBy: z.string().max(120).default("admin"),
});

const TestEmailSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(2).max(200).default("RapidTech Labs — SMTP Test Email"),
  bodyText: z
    .string()
    .min(2)
    .max(2000)
    .default(
      "Your free email automation using your App Password is connected and working!"
    ),
});

router.use(requireAdminAuth);

/**
 * Sends a quick test email using your configured SMTP App Password inbox.
 */
router.post(
  "/test-email",
  validateBody(TestEmailSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof TestEmailSchema>;
    const result = await emailService.sendEmail({
      to: body.to,
      subject: body.subject,
      bodyText: body.bodyText,
      unsubscribeToken: "test-token",
    });
    res.json({ sent: true, data: result });
  })
);

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.messageLog.findMany({
      where: {
        status: "PENDING_APPROVAL",
        direction: "OUTBOUND",
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { lead: true },
    });

    const data = rows.map(mapMessageLog);
    res.json({ data, count: data.length });
  })
);

router.get(
  "/quotas",
  asyncHandler(async (_req, res) => {
    const [emailInboxes, whatsapp] = await Promise.all([
      getInboxQuotaStatus(),
      getWhatsAppQuotaStatus(),
    ]);
    res.json({ data: { emailInboxes, whatsapp } });
  })
);

router.post(
  "/:id/approve",
  validateBody(ApproveDraftSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid message id", 400);
    }

    const msg = await prisma.messageLog.findUnique({ where: { id } });
    if (!msg) {
      throw new AppError("Draft message not found", 404);
    }
    if (!["PENDING_APPROVAL", "DRAFT", "APPROVED"].includes(msg.status)) {
      throw new AppError(`Cannot approve message with status=${msg.status}`, 409);
    }

    const updated = await prisma.messageLog.update({
      where: { id },
      data: {
        ...(req.body.subject ? { subject: req.body.subject } : {}),
        ...(req.body.bodyText ? { bodyText: req.body.bodyText } : {}),
        status: "APPROVED",
        approvalRequired: false,
        approvedBy: req.body.approvedBy,
        approvedAt: new Date(),
      },
    });

    let scheduled = null;
    if (updated.sequenceStep === 0 || updated.sequenceStep >= 99) {
      scheduled = await scheduleMessageInBusinessHours(updated);
    } else {
      const prevSent = await prisma.messageLog.findFirst({
        where: {
          leadId: updated.leadId,
          channel: updated.channel,
          direction: "OUTBOUND",
          sequenceStep: updated.sequenceStep - 1,
          status: { in: ["SENT", "DELIVERED", "READ"] },
        },
        select: { sentAt: true },
      });

      if (prevSent) {
        scheduled = await scheduleMessageInBusinessHours(updated, {
          baseDate: prevSent.sentAt ?? new Date(),
        });
      }
    }

    const refreshed = await prisma.messageLog.findUnique({
      where: { id },
      include: { lead: true },
    });

    res.json({
      data: refreshed ? mapMessageLog(refreshed) : null,
      scheduled,
    });
  })
);

router.post(
  "/:id/reject",
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid message id", 400);
    }

    const existing = await prisma.messageLog.findFirst({
      where: {
        id,
        status: { in: ["PENDING_APPROVAL", "DRAFT"] },
      },
    });
    if (!existing) {
      throw new AppError("Pending draft not found", 404);
    }

    const updated = await prisma.messageLog.update({
      where: { id },
      data: { status: "REJECTED" },
    });
    res.json({ data: mapMessageLog(updated) });
  })
);

router.post(
  "/campaigns/:campaignId/schedule-approved",
  asyncHandler(async (req, res) => {
    const campaignId = req.params.campaignId ?? "";
    if (!UUID_REGEX.test(campaignId)) {
      throw new AppError("Invalid campaign id", 400);
    }

    const ready = await prisma.messageLog.findMany({
      where: {
        campaignId,
        direction: "OUTBOUND",
        sequenceStep: 0,
        status: "APPROVED",
      },
      take: 200,
    });

    const scheduledIds: string[] = [];
    for (const msg of ready) {
      await scheduleMessageInBusinessHours(msg);
      scheduledIds.push(msg.id);
    }

    res.json({
      data: {
        campaignId,
        scheduledCount: scheduledIds.length,
        messageIds: scheduledIds,
      },
    });
  })
);

export default router;
