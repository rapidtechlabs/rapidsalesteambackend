import type { Lead } from "@prisma/client";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import type { ChannelType, IntentType } from "../../types/domain";
import { fetchWithRetry } from "../../utils/http";
import { WhatsAppService } from "../outreach/whatsapp.service";

export interface HotLeadAlertPayload {
  lead: Lead;
  channel: ChannelType;
  intent: IntentType;
  qualificationScore: number;
  prospectMessage: string;
  aiSummary?: string;
  bookingLinkSent: boolean;
}

export class NotificationsService {
  private readonly whatsappService: WhatsAppService;

  constructor(whatsappService: WhatsAppService = new WhatsAppService()) {
    this.whatsappService = whatsappService;
  }

  private formatAlertMessage(payload: HotLeadAlertPayload): string {
    const { lead } = payload;
    return [
      `HOT LEAD ALERT — ${payload.intent} (Score: ${payload.qualificationScore}/100)`,
      ``,
      `Company: ${lead.companyName}`,
      `Contact: ${lead.contactFullName ?? "N/A"} (${lead.contactTitle ?? "N/A"})`,
      `Region: ${[lead.city, lead.country].filter(Boolean).join(", ") || "Unknown"} (${lead.timezone})`,
      `Channel: ${payload.channel}`,
      `Email: ${lead.contactEmail ?? "—"}`,
      `Phone/WA: ${lead.contactWhatsapp ?? lead.contactPhoneE164 ?? "—"}`,
      `Matched Offer: ${lead.researchMatchedOffer ?? "TBD"}`,
      `Cal.com Link Sent: ${payload.bookingLinkSent ? "YES" : "Pending approval"}`,
      ``,
      `Prospect said:`,
      `"${payload.prospectMessage.slice(0, 500)}"`,
      payload.aiSummary ? `\nSummary: ${payload.aiSummary}` : "",
    ]
      .filter((line) => line !== undefined)
      .join("\n");
  }

  public async notifyOwnerHotLead(payload: HotLeadAlertPayload): Promise<{
    telegramSent: boolean;
    whatsappSent: boolean;
  }> {
    const text = this.formatAlertMessage(payload);
    let telegramSent = false;
    let whatsappSent = false;

    if (env.OWNER_TELEGRAM_BOT_TOKEN && env.OWNER_TELEGRAM_CHAT_ID) {
      try {
        const url = `https://api.telegram.org/bot${env.OWNER_TELEGRAM_BOT_TOKEN}/sendMessage`;
        const res = await fetchWithRetry(url, {
          method: "POST",
          timeoutMs: 10000,
          retries: 1,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: env.OWNER_TELEGRAM_CHAT_ID,
            text,
            disable_web_page_preview: true,
          }),
        });
        telegramSent = res.ok;
        if (!res.ok) {
          logger.warn({ status: res.status }, "Telegram owner alert failed");
        } else {
          logger.info({ leadId: payload.lead.id }, "Telegram hot lead alert sent");
        }
      } catch (err) {
        logger.error({ err }, "Telegram notification error");
      }
    }

    if (env.OWNER_WHATSAPP_NUMBER && this.whatsappService.isConfigured()) {
      try {
        await this.whatsappService.sendTextMessage({
          toE164: env.OWNER_WHATSAPP_NUMBER,
          text,
        });
        whatsappSent = true;
        logger.info({ leadId: payload.lead.id }, "WhatsApp hot lead alert sent to owner");
      } catch (err) {
        logger.error({ err }, "Owner WhatsApp notification error");
      }
    }

    return { telegramSent, whatsappSent };
  }
}
