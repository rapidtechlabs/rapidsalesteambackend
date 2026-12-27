import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import {
  asConversationHistory,
  asIntentHistory,
  asStringArray,
  type ConversationTurnDto,
  type IntentHistoryItemDto,
} from "../../db/mappers";
import {
  cancelPendingOutreachForLead,
  scheduleMessageInBusinessHours,
} from "../../queues/outreach.queue";
import {
  RAPIDTECH_OFFERINGS,
  type ChannelType,
  type IntentType,
  type SupportedLanguage,
} from "../../types/domain";
import { getMandatoryOptOutLine } from "../../utils/compliance";
import { normalizeEmail, normalizePhoneE164 } from "../../utils/normalize";
import { suppressLeadGlobally } from "../compliance/suppression.service";
import { generateStructuredJson } from "../research/geminiClient";
import { NotificationsService } from "./notifications.service";
import { RagService } from "./rag.service";

const ClosingResponseSchema = z.object({
  intent: z.enum([
    "INTERESTED",
    "ASKING_QUESTION",
    "OBJECTION",
    "BOOK_CALL",
    "NOT_INTERESTED",
    "UNSUBSCRIBE",
    "OUT_OF_OFFICE",
    "UNKNOWN",
  ]),
  confidence: z.number().min(0).max(1),
  replyText: z.string().max(2500),
  qualificationScore: z.number().int().min(0).max(100),
  objectionDetected: z.string().max(300).optional().nullable(),
  estimatedBudgetRange: z.string().max(120).optional().nullable(),
  estimatedTimeline: z.string().max(120).optional().nullable(),
  shouldSendBookingLink: z.boolean(),
  shouldEscalateToOwner: z.boolean(),
  summary: z.string().min(5).max(800),
});

const FAST_UNSUBSCRIBE_REGEX =
  /^\s*(stop|unsubscribe|remove me|opt[\s-]?out|dnd|do not contact|please stop|إيقاف|बंद करा|रुकें)\s*[.!]?\s*$/i;

const FAST_UNSUBSCRIBE_PHRASE =
  /\b(unsubscribe me|remove me from your list|take me off your list|stop emailing me|stop messaging me|do not contact me)\b/i;

export interface InboundMessageInput {
  channel: ChannelType;
  fromAddress: string;
  text: string;
  subject?: string;
  providerMessageId?: string;
  inReplyTo?: string;
}

export interface InboundHandlingResult {
  matchedLead: boolean;
  leadId?: string;
  duplicate?: boolean;
  intent?: IntentType;
  suppressed?: boolean;
  replyScheduled?: boolean;
  replyPendingApproval?: boolean;
  escalated?: boolean;
}

export class ClosingAgentService {
  private readonly ragService: RagService;
  private readonly notificationsService: NotificationsService;

  constructor(
    ragService: RagService = new RagService(),
    notificationsService: NotificationsService = new NotificationsService()
  ) {
    this.ragService = ragService;
    this.notificationsService = notificationsService;
  }

  public async handleInboundMessage(
    input: InboundMessageInput
  ): Promise<InboundHandlingResult> {
    const cleanText = input.text.trim();
    if (!cleanText) return { matchedLead: false };

    if (input.providerMessageId) {
      const existingMsg = await prisma.messageLog.findFirst({
        where: {
          providerMessageId: input.providerMessageId,
          direction: "INBOUND",
        },
        select: { id: true },
      });
      if (existingMsg) {
        return { matchedLead: true, duplicate: true };
      }
    }

    const normalizedEmailAddr =
      input.channel === "EMAIL" ? normalizeEmail(input.fromAddress) : undefined;
    const normalizedPhoneAddr =
      input.channel === "WHATSAPP"
        ? (normalizePhoneE164(input.fromAddress).e164 ?? input.fromAddress)
        : undefined;

    const lead =
      input.channel === "EMAIL"
        ? normalizedEmailAddr
          ? await prisma.lead.findUnique({
              where: { contactEmail: normalizedEmailAddr },
            })
          : null
        : await prisma.lead.findFirst({
            where: {
              OR: [
                { contactWhatsapp: normalizedPhoneAddr },
                { contactPhoneE164: normalizedPhoneAddr },
              ],
            },
          });

    if (!lead) {
      logger.info(
        { channel: input.channel, from: input.fromAddress },
        "Inbound message from unrecognized sender; ignoring"
      );
      return { matchedLead: false };
    }

    const campaign = await prisma.campaign.findUnique({
      where: { id: lead.campaignId },
      select: { modeOverride: true },
    });
    const effectiveMode = campaign?.modeOverride ?? env.MODE;

    await cancelPendingOutreachForLead(lead.id);

    const inboundLog = await prisma.messageLog.create({
      data: {
        leadId: lead.id,
        campaignId: lead.campaignId,
        channel: input.channel,
        direction: "INBOUND",
        sequenceStep: 99,
        language: lead.language,
        subject: input.subject?.slice(0, 300) ?? null,
        bodyText: cleanText,
        whatsappTemplateParams: [],
        recipientAddress: input.fromAddress.slice(0, 191),
        provider: "INBOUND_WEBHOOK",
        providerMessageId: input.providerMessageId ?? null,
        inReplyToMessageId: input.inReplyTo ?? null,
        status: "DELIVERED",
        approvalRequired: false,
        deliveredAt: new Date(),
        complianceRegime: lead.complianceRegime,
        complianceOptOutIncluded: false,
        complianceAddressIncluded: false,
        complianceDndClear: true,
        complianceInBusinessHours: true,
        complianceTimezone: lead.timezone,
      },
    });

    const isFirstReply = !lead.lastRepliedAt;
    const nextLeadStatus = [
      "NEW",
      "RESEARCHED",
      "DRAFT_READY",
      "QUEUED",
      "CONTACTED",
    ].includes(lead.status)
      ? "REPLIED"
      : lead.status;

    const updatedLead = await prisma.lead.update({
      where: { id: lead.id },
      data: {
        lastRepliedAt: new Date(),
        status: nextLeadStatus,
      },
    });

    if (isFirstReply) {
      await prisma.campaign.update({
        where: { id: lead.campaignId },
        data: { metricsReplied: { increment: 1 } },
      });
    }

    let conv = await prisma.conversationState.findUnique({
      where: { leadId: lead.id },
    });
    if (!conv) {
      conv = await prisma.conversationState.create({
        data: {
          leadId: lead.id,
          campaignId: lead.campaignId,
          activeChannel: input.channel,
          language: lead.language,
          proposedOffer: lead.researchMatchedOffer,
          history: [],
          intentHistory: [],
          objectionsRaised: [],
          questionsAnswered: [],
        },
      });
    }

    const history: ConversationTurnDto[] = asConversationHistory(conv.history);
    const intentHistory: IntentHistoryItemDto[] = asIntentHistory(
      conv.intentHistory
    );
    const objectionsRaised = asStringArray(conv.objectionsRaised);

    const prospectTurn: ConversationTurnDto = {
      role: "PROSPECT",
      channel: input.channel,
      content: cleanText,
      messageLogId: inboundLog.id,
      timestamp: new Date().toISOString(),
    };
    history.push(prospectTurn);

    // Fast deterministic opt-out keyword check
    if (
      FAST_UNSUBSCRIBE_REGEX.test(cleanText) ||
      FAST_UNSUBSCRIBE_PHRASE.test(cleanText)
    ) {
      prospectTurn.detectedIntent = "UNSUBSCRIBE";
      intentHistory.push({
        intent: "UNSUBSCRIBE",
        confidence: 1,
        timestamp: new Date().toISOString(),
      });

      await prisma.conversationState.update({
        where: { id: conv.id },
        data: {
          activeChannel: input.channel,
          lastMessageAt: new Date(),
          history: history as unknown as Prisma.InputJsonValue,
          intentHistory: intentHistory as unknown as Prisma.InputJsonValue,
        },
      });

      await suppressLeadGlobally({
        lead: updatedLead,
        reason: "UNSUBSCRIBE",
        sourceChannel: input.channel,
        originalMessage: cleanText,
        addedBy: "AI_AGENT_KEYWORD",
      });

      return {
        matchedLead: true,
        leadId: lead.id,
        intent: "UNSUBSCRIBE",
        suppressed: true,
      };
    }

    if (conv.humanTakeover || conv.paused || conv.aiReplyCount >= conv.maxAiReplies) {
      await prisma.conversationState.update({
        where: { id: conv.id },
        data: {
          activeChannel: input.channel,
          lastMessageAt: new Date(),
          history: history as unknown as Prisma.InputJsonValue,
        },
      });
      return {
        matchedLead: true,
        leadId: lead.id,
        intent: conv.currentIntent,
      };
    }

    const ragDocs = await this.ragService.retrieve(
      cleanText,
      lead.researchMatchedOffer ?? undefined,
      4
    );
    const ragContext = ragDocs
      .map((d) => `[${d.category}] ${d.title}:\n${d.content}`)
      .join("\n\n");

    const offerInfo = lead.researchMatchedOffer
      ? RAPIDTECH_OFFERINGS[lead.researchMatchedOffer]
      : undefined;

    const historyText = history
      .slice(-10)
      .map((turn) => `${turn.role} (${turn.channel}): ${turn.content}`)
      .join("\n");

    const systemInstruction = `You are the autonomous B2B Sales & Closing Agent for ${env.COMPANY_NAME} (${env.COMPANY_DOMAIN}).
You handle replies across Email and WhatsApp in the prospect's language (${lead.language}) with cultural tone: ${lead.culturalTone ?? "polite, concise, executive B2B tone"}.

STRICT GROUNDING RULES:
- Use ONLY facts from the RapidTech Labs Knowledge Base below for pricing, timelines, SLAs, IP ownership, and case studies.
- Core value proposition: Bi-weekly sprints, 100% IP ownership, dedicated SLA support.
- Booking URL: ${env.BOOKING_URL}
- Never invent guarantees, discounts, or fake client names.
- Never push or argue if the prospect says not interested or unsubscribe.
- Keep Email replies under 130 words and WhatsApp replies under 75 words.

INTENT CLASSIFICATION (choose exactly one):
- INTERESTED, BOOK_CALL, ASKING_QUESTION, OBJECTION, NOT_INTERESTED, UNSUBSCRIBE, OUT_OF_OFFICE, UNKNOWN

RapidTech Labs RAG Knowledge Base:
${ragContext}

Return valid JSON only matching the requested schema.`;

    const prompt = `Prospect Profile:
- Company: ${lead.companyName}
- Contact: ${lead.contactFullName ?? "Prospect"} (${lead.contactTitle ?? "Decision Maker"})
- Country/City: ${[lead.city, lead.country].filter(Boolean).join(", ")}
- Matched Offer: ${offerInfo ? `${offerInfo.name} (${offerInfo.typicalStartingRangeUSD})` : "Custom Software / AI Automation"}
- Website Research Summary: ${lead.researchSummary ?? "N/A"}
- Channel: ${input.channel}

Conversation History:
${historyText}

Analyze the latest prospect message and respond with JSON:
{
  "intent": "...",
  "confidence": 0.0-1.0,
  "replyText": "Localized reply in ${lead.language} (empty string if UNSUBSCRIBE/NOT_INTERESTED/OUT_OF_OFFICE)",
  "qualificationScore": 0-100,
  "objectionDetected": "string or null",
  "estimatedBudgetRange": "string or null",
  "estimatedTimeline": "string or null",
  "shouldSendBookingLink": boolean,
  "shouldEscalateToOwner": boolean,
  "summary": "Brief internal summary for the founder"
}`;

    const { data: decision, model } = await generateStructuredJson({
      model: env.GEMINI_MODEL_CLOSER,
      systemInstruction,
      prompt,
      schema: ClosingResponseSchema,
      temperature: 0.3,
    });

    prospectTurn.detectedIntent = decision.intent;
    prospectTurn.intentConfidence = decision.confidence;
    prospectTurn.ragSourcesUsed = ragDocs.map((d) => d.id);

    intentHistory.push({
      intent: decision.intent,
      confidence: decision.confidence,
      timestamp: new Date().toISOString(),
    });
    if (decision.objectionDetected) {
      objectionsRaised.push(decision.objectionDetected);
    }

    const updatedScore = Math.max(
      conv.qualificationScore,
      decision.qualificationScore
    );

    if (
      decision.intent === "UNSUBSCRIBE" ||
      decision.intent === "NOT_INTERESTED"
    ) {
      await prisma.conversationState.update({
        where: { id: conv.id },
        data: {
          activeChannel: input.channel,
          lastMessageAt: new Date(),
          currentIntent: decision.intent,
          qualificationScore: updatedScore,
          summary: decision.summary,
          history: history as unknown as Prisma.InputJsonValue,
          intentHistory: intentHistory as unknown as Prisma.InputJsonValue,
          objectionsRaised,
        },
      });

      await suppressLeadGlobally({
        lead: updatedLead,
        reason: decision.intent,
        sourceChannel: input.channel,
        originalMessage: cleanText,
        addedBy: "AI_AGENT",
      });

      return {
        matchedLead: true,
        leadId: lead.id,
        intent: decision.intent,
        suppressed: true,
      };
    }

    if (decision.intent === "OUT_OF_OFFICE") {
      await prisma.conversationState.update({
        where: { id: conv.id },
        data: {
          activeChannel: input.channel,
          lastMessageAt: new Date(),
          currentIntent: "OUT_OF_OFFICE",
          paused: true,
          pausedReason: "OUT_OF_OFFICE",
          summary: decision.summary,
          history: history as unknown as Prisma.InputJsonValue,
          intentHistory: intentHistory as unknown as Prisma.InputJsonValue,
        },
      });
      return {
        matchedLead: true,
        leadId: lead.id,
        intent: "OUT_OF_OFFICE",
      };
    }

    const isHotIntent =
      decision.intent === "INTERESTED" ||
      decision.intent === "BOOK_CALL" ||
      decision.shouldSendBookingLink;

    let finalReply = decision.replyText.trim();
    if (isHotIntent && !finalReply.includes(env.BOOKING_URL)) {
      finalReply = `${finalReply}\n\nBook a convenient slot here: ${env.BOOKING_URL}`;
    }

    const optOutLine = getMandatoryOptOutLine(lead.language as SupportedLanguage);
    if (!/stop|unsubscribe|إيقاف|उत्तर दें|उत्तर द्या/i.test(finalReply)) {
      finalReply = `${finalReply}\n\n${optOutLine}`;
    }

    const approvalRequired = effectiveMode === "APPROVAL";
    const recipientAddr =
      input.channel === "EMAIL"
        ? (lead.contactEmail ?? input.fromAddress)
        : (lead.contactWhatsapp ?? lead.contactPhoneE164 ?? input.fromAddress);

    const replySubject =
      input.channel === "EMAIL"
        ? input.subject?.startsWith("Re:")
          ? input.subject
          : `Re: ${input.subject ?? `Quick note for ${lead.companyName}`}`
        : null;

    const escapedReplyHtml = finalReply
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n/g, "<br/>");

    const outboundMsg = await prisma.messageLog.create({
      data: {
        leadId: lead.id,
        campaignId: lead.campaignId,
        channel: input.channel,
        direction: "OUTBOUND",
        sequenceStep: 99,
        language: lead.language,
        subject: replySubject?.slice(0, 300) ?? null,
        bodyText: finalReply,
        bodyHtml:
          input.channel === "EMAIL"
            ? `<div style="font-family: -apple-system, sans-serif; font-size: 14px; line-height: 1.6; color: #1e293b;">${escapedReplyHtml}</div>`
            : null,
        whatsappTemplateParams: [],
        recipientAddress: recipientAddr.slice(0, 191),
        provider: input.channel === "EMAIL" ? env.EMAIL_PROVIDER : "META_WHATSAPP",
        inReplyToMessageId: input.providerMessageId ?? null,
        status: approvalRequired ? "PENDING_APPROVAL" : "APPROVED",
        approvalRequired,
        complianceRegime: lead.complianceRegime,
        complianceOptOutIncluded: true,
        complianceAddressIncluded: false,
        complianceDndClear: true,
        complianceInBusinessHours: true,
        complianceTimezone: lead.timezone,
        aiMetadata: {
          model,
          promptVersion: "v1.0-closer-rag",
          detectedIntent: decision.intent,
          confidence: decision.confidence,
        },
      },
    });

    history.push({
      role: "AGENT",
      channel: input.channel,
      content: finalReply,
      messageLogId: outboundMsg.id,
      ragSourcesUsed: ragDocs.map((d) => d.id),
      timestamp: new Date().toISOString(),
    });

    let replyScheduled = false;
    if (!approvalRequired) {
      await scheduleMessageInBusinessHours(outboundMsg);
      replyScheduled = true;
    }

    let escalated = conv.escalatedToOwner;
    let bookingLinkSent = conv.bookingLinkSent;
    let bookingLinkSentAt = conv.bookingLinkSentAt;
    let escalatedAt = conv.escalatedAt;
    let escalationReason = conv.escalationReason;

    if (isHotIntent) {
      const prevStatus = updatedLead.status;
      const newStatus = decision.intent === "BOOK_CALL" ? "BOOKED" : "QUALIFIED";
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: newStatus },
      });

      if (prevStatus !== "QUALIFIED" && prevStatus !== "BOOKED") {
        await prisma.campaign.update({
          where: { id: lead.campaignId },
          data: {
            metricsInterested: { increment: 1 },
            ...(decision.intent === "BOOK_CALL"
              ? { metricsBooked: { increment: 1 } }
              : {}),
          },
        });
      }

      if (!approvalRequired) {
        bookingLinkSent = true;
        bookingLinkSentAt = new Date();
      }
      if (decision.shouldEscalateToOwner || !conv.escalatedToOwner) {
        await this.notificationsService.notifyOwnerHotLead({
          lead: updatedLead,
          channel: input.channel,
          intent: decision.intent,
          qualificationScore: updatedScore,
          prospectMessage: cleanText,
          aiSummary: decision.summary,
          bookingLinkSent: !approvalRequired,
        });
        escalated = true;
        escalatedAt = new Date();
        escalationReason = decision.intent;
      }
    }

    await prisma.conversationState.update({
      where: { id: conv.id },
      data: {
        activeChannel: input.channel,
        lastMessageAt: new Date(),
        currentIntent: decision.intent,
        qualificationScore: updatedScore,
        estimatedBudgetRange:
          decision.estimatedBudgetRange ?? conv.estimatedBudgetRange,
        estimatedTimeline: decision.estimatedTimeline ?? conv.estimatedTimeline,
        objectionsRaised,
        bookingLinkSent,
        bookingLinkSentAt,
        escalatedToOwner: escalated,
        escalatedAt,
        escalationReason,
        aiReplyCount: { increment: 1 },
        summary: decision.summary,
        history: history as unknown as Prisma.InputJsonValue,
        intentHistory: intentHistory as unknown as Prisma.InputJsonValue,
      },
    });

    return {
      matchedLead: true,
      leadId: lead.id,
      intent: decision.intent,
      replyScheduled,
      replyPendingApproval: approvalRequired,
      escalated: isHotIntent && escalated,
    };
  }
}
