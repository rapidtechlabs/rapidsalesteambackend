import { prisma } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import {
  cancelPendingOutreachForLead,
  scheduleMessageInBusinessHours,
} from "../../queues/outreach.queue";
import type { SupportedLanguage } from "../../types/domain";
import { checkDndStatus, isWithinBusinessHours } from "../../utils/compliance";
import { asStringArray } from "../../db/mappers";
import { DailyCapReachedError, EmailService } from "./email.service";
import { WhatsAppDailyCapError, WhatsAppService } from "./whatsapp.service";

const SUPPRESSED_LEAD_STATUSES = new Set([
  "UNSUBSCRIBED",
  "NOT_INTERESTED",
  "DND_SKIPPED",
  "BOUNCED",
]);

const STOP_FOLLOWUP_STATUSES = new Set([
  "REPLIED",
  "QUALIFIED",
  "BOOKED",
  ...SUPPRESSED_LEAD_STATUSES,
]);

export class OutreachDispatcherService {
  private readonly emailService: EmailService;
  private readonly whatsappService: WhatsAppService;

  constructor(
    emailService: EmailService = new EmailService(),
    whatsappService: WhatsAppService = new WhatsAppService()
  ) {
    this.emailService = emailService;
    this.whatsappService = whatsappService;
  }

  public async dispatchMessageById(messageLogId: string): Promise<void> {
    const msg = await prisma.messageLog.findUnique({
      where: { id: messageLogId },
    });
    if (!msg) {
      logger.warn({ messageLogId }, "MessageLog missing; skipping job");
      return;
    }

    if (["SENT", "DELIVERED", "READ", "CANCELLED", "REJECTED"].includes(msg.status)) {
      logger.debug({ messageLogId, status: msg.status }, "Message already finalized");
      return;
    }

    const [lead, campaign] = await Promise.all([
      prisma.lead.findUnique({ where: { id: msg.leadId } }),
      prisma.campaign.findUnique({ where: { id: msg.campaignId } }),
    ]);

    if (!lead || !campaign) {
      await prisma.messageLog.update({
        where: { id: msg.id },
        data: {
          status: "FAILED",
          failedAt: new Date(),
          errorMessage: "Lead or campaign deleted",
        },
      });
      return;
    }

    if (msg.sequenceStep < 99 && campaign.status === "PAUSED") {
      await scheduleMessageInBusinessHours(msg, { forceNextDay: true });
      return;
    }

    if (msg.sequenceStep < 99 && STOP_FOLLOWUP_STATUSES.has(lead.status)) {
      await cancelPendingOutreachForLead(lead.id);
      return;
    }

    const dnd = await checkDndStatus({
      email: lead.contactEmail,
      phoneE164: lead.contactPhoneE164,
      domain: lead.normalizedDomain,
      channel: msg.channel,
    });
    if (dnd.blocked) {
      await prisma.messageLog.update({
        where: { id: msg.id },
        data: {
          status: "CANCELLED",
          errorMessage: `Blocked by global DND (${dnd.matchedType}: ${dnd.reason})`,
          complianceDndClear: false,
        },
      });
      await cancelPendingOutreachForLead(lead.id);
      return;
    }

    const startHour = campaign.businessHourStart ?? env.BUSINESS_HOUR_START;
    const endHour = campaign.businessHourEnd ?? env.BUSINESS_HOUR_END;
    const allowWeekends = campaign.allowWeekends ?? env.ALLOW_WEEKEND_SENDING;

    const inWindow = isWithinBusinessHours(
      lead.timezone,
      new Date(),
      startHour,
      endHour,
      allowWeekends
    );
    if (msg.sequenceStep < 99 && !inWindow) {
      logger.info(
        { messageLogId, timezone: lead.timezone },
        "Outside local business hours; rescheduling to next 9–5 window"
      );
      await scheduleMessageInBusinessHours(msg, { baseDate: new Date() });
      return;
    }

    let nextAssignedInboxId = lead.assignedInboxId;

    try {
      if (msg.channel === "EMAIL") {
        const result = await this.emailService.sendEmail({
          to: msg.recipientAddress,
          subject: msg.subject ?? `Quick note for ${lead.companyName}`,
          bodyText: msg.bodyText,
          bodyHtml: msg.bodyHtml ?? undefined,
          unsubscribeToken: lead.unsubscribeToken,
          preferredInboxId: lead.assignedInboxId ?? undefined,
          inReplyTo: msg.inReplyToMessageId ?? undefined,
        });

        await prisma.messageLog.update({
          where: { id: msg.id },
          data: {
            status: "SENT",
            sentAt: new Date(),
            provider: result.provider,
            providerMessageId: result.providerMessageId,
            senderInboxId: result.inboxId,
            senderEmail: result.senderEmail,
            senderDomain: result.senderDomain,
            complianceDndClear: true,
            complianceInBusinessHours: inWindow,
          },
        });

        if (!nextAssignedInboxId) {
          nextAssignedInboxId = result.inboxId;
        }
      } else {
        const waResult =
          msg.sequenceStep >= 99
            ? await this.whatsappService.sendTextMessage({
                toE164: msg.recipientAddress,
                text: msg.bodyText,
              })
            : await this.whatsappService.sendTemplateMessage({
                toE164: msg.recipientAddress,
                templateName:
                  msg.whatsappTemplateName ?? `rtl_intro_${lead.language}`,
                language: msg.language as SupportedLanguage,
                bodyParams: asStringArray(msg.whatsappTemplateParams),
              });

        await prisma.messageLog.update({
          where: { id: msg.id },
          data: {
            status: "SENT",
            sentAt: new Date(),
            provider: "META_WHATSAPP",
            providerMessageId: waResult.providerMessageId,
            complianceDndClear: true,
            complianceInBusinessHours: inWindow,
          },
        });
      }

      const isFirstTouch = msg.sequenceStep === 0 && !lead.lastContactedAt;
      const now = new Date();
      const nextStatus =
        msg.sequenceStep < 99 &&
        ["NEW", "RESEARCHED", "DRAFT_READY", "QUEUED"].includes(lead.status)
          ? "CONTACTED"
          : lead.status;

      await prisma.lead.update({
        where: { id: lead.id },
        data: {
          lastContactedAt: now,
          assignedInboxId: nextAssignedInboxId,
          sequenceStep:
            msg.sequenceStep < 99
              ? Math.max(lead.sequenceStep, msg.sequenceStep + 1)
              : lead.sequenceStep,
          status: nextStatus,
        },
      });

      if (isFirstTouch) {
        await prisma.campaign.update({
          where: { id: campaign.id },
          data: { metricsContacted: { increment: 1 } },
        });
      }

      if (msg.sequenceStep < 2) {
        const nextMsg = await prisma.messageLog.findFirst({
          where: {
            leadId: lead.id,
            channel: msg.channel,
            direction: "OUTBOUND",
            sequenceStep: msg.sequenceStep + 1,
            status: "APPROVED",
          },
        });
        if (nextMsg) {
          await scheduleMessageInBusinessHours(nextMsg, { baseDate: now });
        }
      }
    } catch (err) {
      if (
        err instanceof DailyCapReachedError ||
        err instanceof WhatsAppDailyCapError
      ) {
        logger.warn(
          { messageLogId, channel: msg.channel },
          "Daily cap reached; rescheduling for next local business day"
        );
        await scheduleMessageInBusinessHours(msg, { forceNextDay: true });
        return;
      }

      const errorMessage = err instanceof Error ? err.message : String(err);
      await prisma.messageLog.update({
        where: { id: msg.id },
        data: {
          status: "FAILED",
          failedAt: new Date(),
          errorMessage: errorMessage.slice(0, 1500),
          retryCount: { increment: 1 },
        },
      });
      throw err;
    }
  }
}
