import { DateTime } from "luxon";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { getRedisClient } from "../../config/redis";
import type { SupportedLanguage } from "../../types/domain";
import { fetchWithRetry } from "../../utils/http";

export interface WhatsAppSendResult {
  providerMessageId: string;
  to: string;
}

interface MetaMessagesResponse {
  messages?: Array<{ id?: string }>;
  error?: { message?: string; code?: number };
}

const META_LANGUAGE_CODES: Record<SupportedLanguage, string> = {
  en: "en_US",
  ar: "ar",
  es: "es",
  de: "de",
  fr: "fr",
  hi: "hi",
  mr: "mr",
  pt: "pt_BR",
};

function waCapKey(): string {
  return `rapidtech:wa_cap:${DateTime.utc().toFormat("yyyy-LL-dd")}`;
}

export class WhatsAppDailyCapError extends Error {
  constructor(message = "WhatsApp daily cap reached") {
    super(message);
    this.name = "WhatsAppDailyCapError";
  }
}

export async function getWhatsAppQuotaStatus(): Promise<{
  usedToday: number;
  dailyCap: number;
}> {
  const redis = getRedisClient();
  const raw = await redis.get(waCapKey());
  return {
    usedToday: raw ? Number(raw) : 0,
    dailyCap: env.WHATSAPP_DAILY_CAP,
  };
}

/**
 * Official Meta WhatsApp Business Cloud API client.
 * - Uses pre-approved localized templates for outbound cold initiation & follow-ups.
 * - Uses free-form text messages strictly inside an active 24h inbound reply window.
 */
export class WhatsAppService {
  public isConfigured(): boolean {
    return Boolean(env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_ACCESS_TOKEN);
  }

  private getEndpoint(): string {
    return `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  }

  private formatRecipient(phoneE164: string): string {
    // Meta Cloud API expects digits only without leading '+'
    return phoneE164.replace(/[^\d]/g, "");
  }

  private async reserveSlot(): Promise<void> {
    const redis = getRedisClient();
    const key = waCapKey();
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 60 * 60 * 48);
    }
    if (count > env.WHATSAPP_DAILY_CAP) {
      await redis.decr(key);
      throw new WhatsAppDailyCapError();
    }
  }

  private async releaseSlot(): Promise<void> {
    const redis = getRedisClient();
    const key = waCapKey();
    const cur = await redis.get(key);
    if (cur && Number(cur) > 0) {
      await redis.decr(key);
    }
  }

  public async sendTemplateMessage(params: {
    toE164: string;
    templateName: string;
    language: SupportedLanguage;
    bodyParams: string[];
  }): Promise<WhatsAppSendResult> {
    if (!this.isConfigured()) {
      throw new Error(
        "WhatsApp Cloud API credentials (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN) are missing"
      );
    }

    await this.reserveSlot();
    const to = this.formatRecipient(params.toE164);

    const components =
      params.bodyParams.length > 0
        ? [
            {
              type: "body",
              parameters: params.bodyParams.map((text) => ({
                type: "text",
                text: text.slice(0, 1024),
              })),
            },
          ]
        : undefined;

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template: {
        name: params.templateName,
        language: {
          code: META_LANGUAGE_CODES[params.language] ?? "en_US",
        },
        ...(components ? { components } : {}),
      },
    };

    try {
      const res = await fetchWithRetry(this.getEndpoint(), {
        method: "POST",
        timeoutMs: 15000,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as MetaMessagesResponse;
      if (!res.ok) {
        throw new Error(
          `Meta WhatsApp template send failed (${res.status}): ${data.error?.message ?? "Unknown error"}`
        );
      }

      const providerMessageId = data.messages?.[0]?.id ?? `wa-${Date.now()}`;
      logger.info(
        { to, templateName: params.templateName, language: params.language },
        "WhatsApp template message sent"
      );

      return { providerMessageId, to };
    } catch (err) {
      await this.releaseSlot();
      throw err;
    }
  }

  /**
   * Sends a free-form WhatsApp text reply (valid inside the 24-hour customer service
   * session window after the prospect messages us, or to owner escalation number).
   */
  public async sendTextMessage(params: {
    toE164: string;
    text: string;
  }): Promise<WhatsAppSendResult> {
    if (!this.isConfigured()) {
      throw new Error("WhatsApp Cloud API credentials are missing");
    }

    const to = this.formatRecipient(params.toE164);
    const res = await fetchWithRetry(this.getEndpoint(), {
      method: "POST",
      timeoutMs: 15000,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: {
          preview_url: true,
          body: params.text.slice(0, 4096),
        },
      }),
    });

    const data = (await res.json()) as MetaMessagesResponse;
    if (!res.ok) {
      throw new Error(
        `Meta WhatsApp text send failed (${res.status}): ${data.error?.message ?? "Unknown error"}`
      );
    }

    const providerMessageId = data.messages?.[0]?.id ?? `wa-${Date.now()}`;
    logger.info({ to }, "WhatsApp text message sent");
    return { providerMessageId, to };
  }
}
