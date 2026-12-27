import { DndIdentifierType, DndScope } from "@prisma/client";
import { DateTime } from "luxon";
import { prisma } from "../config/database";
import { env } from "../config/env";
import type {
  ChannelType,
  ComplianceRegime,
  SupportedLanguage,
} from "../types/domain";

export interface ComplianceRequirements {
  regime: ComplianceRegime;
  requiresExplicitOptOutLine: boolean;
  requiresPhysicalAddressFooter: boolean;
  gdprLegitimateInterestBasis: boolean;
}

export function evaluateComplianceRequirements(
  regime: ComplianceRegime
): ComplianceRequirements {
  return {
    regime,
    requiresExplicitOptOutLine:
      env.COMPLIANCE_ENFORCE_META_OPT_OUT ||
      env.COMPLIANCE_ENFORCE_GDPR ||
      env.COMPLIANCE_ENFORCE_CAN_SPAM,
    requiresPhysicalAddressFooter:
      regime === "CAN_SPAM" || regime === "GDPR" || env.COMPLIANCE_ENFORCE_CAN_SPAM,
    gdprLegitimateInterestBasis: regime === "GDPR",
  };
}

const OPT_OUT_LINE_BY_LANG: Record<SupportedLanguage, string> = {
  en: "Reply STOP or click unsubscribe anytime if you'd prefer not to hear from us.",
  ar: "إذا كنت لا ترغب في استلام رسائل أخرى، يرجى الرد بكلمة إيقاف في أي وقت.",
  es: "Responde STOP si prefieres no recibir más mensajes de nuestra parte.",
  de: "Antworten Sie jederzeit mit STOP, wenn Sie keine weiteren Nachrichten erhalten möchten.",
  fr: "Répondez STOP à tout moment si vous ne souhaitez plus recevoir nos messages.",
  hi: "यदि आप भविष्य में संदेश नहीं चाहते हैं, तो कृपया STOP लिखकर उत्तर दें।",
  mr: "भविष्यात संदेश नको असल्यास कृपया STOP असे उत्तर द्या.",
  pt: "Responda STOP a qualquer momento se preferir não receber mais mensagens.",
};

export function getMandatoryOptOutLine(language: SupportedLanguage): string {
  return OPT_OUT_LINE_BY_LANG[language] ?? OPT_OUT_LINE_BY_LANG.en;
}

/**
 * Checks whether any identifier (email, E.164 phone, corporate domain) is on the global DND list.
 */
export async function checkDndStatus(params: {
  email?: string | null;
  phoneE164?: string | null;
  domain?: string | null;
  channel?: ChannelType;
}): Promise<{ blocked: boolean; matchedType?: string; reason?: string }> {
  const orConditions: Array<{
    identifierType: DndIdentifierType;
    identifierValue: string;
  }> = [];

  if (params.email) {
    orConditions.push({
      identifierType: DndIdentifierType.EMAIL,
      identifierValue: params.email.trim().toLowerCase(),
    });
  }
  if (params.phoneE164) {
    orConditions.push({
      identifierType: DndIdentifierType.PHONE,
      identifierValue: params.phoneE164.trim(),
    });
  }
  if (params.domain) {
    orConditions.push({
      identifierType: DndIdentifierType.DOMAIN,
      identifierValue: params.domain.trim().toLowerCase(),
    });
  }

  if (orConditions.length === 0) {
    return { blocked: false };
  }

  const allowedScopes: DndScope[] = params.channel
    ? [DndScope.GLOBAL, params.channel === "EMAIL" ? DndScope.EMAIL : DndScope.WHATSAPP]
    : [DndScope.GLOBAL, DndScope.EMAIL, DndScope.WHATSAPP];

  const entry = await prisma.dndList.findFirst({
    where: {
      OR: orConditions,
      scope: { in: allowedScopes },
    },
    select: {
      identifierType: true,
      reason: true,
    },
  });

  if (!entry) {
    return { blocked: false };
  }

  return {
    blocked: true,
    matchedType: entry.identifierType,
    reason: entry.reason,
  };
}

/**
 * Computes the next timestamp strictly inside the prospect's local business hours
 * (default 9:00 AM - 5:00 PM Mon-Fri).
 */
export function computeNextBusinessWindow(
  timezone: string,
  options?: {
    fromDate?: Date;
    startHour?: number;
    endHour?: number;
    allowWeekends?: boolean;
  }
): Date {
  const startHour = options?.startHour ?? env.BUSINESS_HOUR_START;
  const endHour = options?.endHour ?? env.BUSINESS_HOUR_END;
  const allowWeekends = options?.allowWeekends ?? env.ALLOW_WEEKEND_SENDING;

  const safeTz = DateTime.local().setZone(timezone).isValid ? timezone : "UTC";
  let dt = DateTime.fromJSDate(options?.fromDate ?? new Date(), { zone: safeTz });

  const advanceToNextDay = (current: DateTime) =>
    current.plus({ days: 1 }).set({
      hour: startHour,
      minute: Math.floor(Math.random() * 25),
      second: 0,
      millisecond: 0,
    });

  while (!allowWeekends && (dt.weekday === 6 || dt.weekday === 7)) {
    dt = advanceToNextDay(dt);
  }

  if (dt.hour < startHour) {
    dt = dt.set({
      hour: startHour,
      minute: Math.floor(Math.random() * 25),
      second: 0,
      millisecond: 0,
    });
  } else if (dt.hour >= endHour) {
    dt = advanceToNextDay(dt);
    while (!allowWeekends && (dt.weekday === 6 || dt.weekday === 7)) {
      dt = advanceToNextDay(dt);
    }
  }

  return dt.toJSDate();
}

export function isWithinBusinessHours(
  timezone: string,
  date: Date = new Date(),
  startHour: number = env.BUSINESS_HOUR_START,
  endHour: number = env.BUSINESS_HOUR_END,
  allowWeekends: boolean = env.ALLOW_WEEKEND_SENDING
): boolean {
  const safeTz = DateTime.local().setZone(timezone).isValid ? timezone : "UTC";
  const dt = DateTime.fromJSDate(date, { zone: safeTz });
  if (!allowWeekends && (dt.weekday === 6 || dt.weekday === 7)) {
    return false;
  }
  return dt.hour >= startHour && dt.hour < endHour;
}
