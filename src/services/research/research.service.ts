import type { Lead } from "@prisma/client";
import { prisma } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { asNumberArray, asStringArray } from "../../db/mappers";
import {
  RAPIDTECH_OFFERINGS,
  type ChannelType,
  type OfferKey,
  type SupportedLanguage,
} from "../../types/domain";
import {
  checkDndStatus,
  getMandatoryOptOutLine,
} from "../../utils/compliance";
import { generateStructuredJson } from "./geminiClient";
import {
  buildResearchSystemPrompt,
  buildSequenceSystemPrompt,
  OutreachSequenceSchema,
  ResearchAnalysisSchema,
} from "./prompts";
import { scrapeProspectWebsite } from "./websiteScraper.service";

export interface ResearchBatchResult {
  campaignId: string;
  processed: number;
  succeeded: number;
  failed: number;
  skippedDnd: number;
  draftsCreated: number;
  errors: Array<{ leadId: string; message: string }>;
}

function ensureCompliantEmailBody(params: {
  bodyText: string;
  language: SupportedLanguage;
  unsubscribeToken: string;
  requiresPhysicalAddressFooter: boolean;
}): {
  bodyText: string;
  bodyHtml: string;
  optOutIncluded: boolean;
  addressIncluded: boolean;
} {
  const optOutLine = getMandatoryOptOutLine(params.language);
  const unsubscribeUrl = `${env.UNSUBSCRIBE_BASE_URL}?token=${encodeURIComponent(
    params.unsubscribeToken
  )}`;

  let text = params.bodyText.trim();
  const hasStopCue = /stop|unsubscribe|إيقاف|उत्तर दें|उत्तर द्या/i.test(text);
  if (!hasStopCue) {
    text = `${text}\n\n${optOutLine}`;
  }

  const footerParts = [`Unsubscribe: ${unsubscribeUrl}`];
  let addressIncluded = false;
  if (params.requiresPhysicalAddressFooter) {
    footerParts.push(env.COMPANY_LEGAL_ADDRESS);
    addressIncluded = true;
  }

  const finalText = `${text}\n\n--\n${env.COMPANY_NAME} (${env.COMPANY_DOMAIN})\n${footerParts.join(" | ")}`;

  const escapedHtml = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>");

  const finalHtml = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 1.6; color: #1e293b;">
  <p>${escapedHtml}</p>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
  <p style="font-size: 12px; color: #64748b;">
    ${env.COMPANY_NAME} · <a href="https://${env.COMPANY_DOMAIN}" style="color: #4f46e5;">${env.COMPANY_DOMAIN}</a><br/>
    ${addressIncluded ? `${env.COMPANY_LEGAL_ADDRESS}<br/>` : ""}
    <a href="${unsubscribeUrl}" style="color: #64748b;">Unsubscribe</a>
  </p>
</div>`;

  return {
    bodyText: finalText,
    bodyHtml: finalHtml,
    optOutIncluded: true,
    addressIncluded,
  };
}

function ensureCompliantWhatsAppBody(
  bodyText: string,
  language: SupportedLanguage
): string {
  const optOutLine = getMandatoryOptOutLine(language);
  const text = bodyText.trim();
  if (/stop|إيقاف|उत्तर दें|उत्तर द्या/i.test(text)) {
    return text;
  }
  return `${text}\n\n${optOutLine}`;
}

export class ResearchService {
  public async researchLead(leadId: string): Promise<Lead> {
    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) {
      throw new Error(`Lead not found: ${leadId}`);
    }

    if (["UNSUBSCRIBED", "NOT_INTERESTED", "DND_SKIPPED"].includes(lead.status)) {
      throw new Error(`Lead ${leadId} is suppressed (status=${lead.status})`);
    }

    const campaign = await prisma.campaign.findUnique({
      where: { id: lead.campaignId },
      select: { preferredOffer: true },
    });
    const preferredOffer = campaign?.preferredOffer ?? undefined;

    const scraped = lead.website
      ? await scrapeProspectWebsite(lead.website)
      : null;

    const evidenceBlock = [
      `Company: ${lead.companyName}`,
      `Industry: ${lead.industry ?? "Unknown"}`,
      `Location: ${[lead.city, lead.state, lead.country].filter(Boolean).join(", ") || "Unknown"}`,
      `Company Size: ${lead.companySize ?? (lead.employeeCount ? `${lead.employeeCount} employees` : "Unknown")}`,
      `Decision Maker: ${lead.contactFullName ?? "Unknown"} (${lead.contactTitle ?? "Unknown title"})`,
      lead.rating ? `Google Rating: ${lead.rating} (${lead.reviewCount ?? 0} reviews)` : "",
      lead.description ? `Provider Description: ${lead.description}` : "",
      preferredOffer
        ? `Campaign Preferred Offer Hint: ${preferredOffer} (${RAPIDTECH_OFFERINGS[preferredOffer].name})`
        : "",
      scraped
        ? `Website URL: ${scraped.url}\nScraper: ${scraped.scraperUsed}\nTitle: ${scraped.title ?? "N/A"}\nDetected Tech Hints: ${scraped.techStackHints.join(", ") || "None detected"}\nSignals: HTTPS=${scraped.signals.hasHttps}, WhatsAppWidget=${scraped.signals.hasWhatsAppWidget}, ChatWidget=${scraped.signals.hasChatWidget}, OnlineBooking=${scraped.signals.hasBookingSignal}\nWebsite Content Snippet:\n${scraped.textSnippet}`
        : "Website Content: Unavailable (base analysis strictly on industry, location, and business profile metadata).",
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = `Analyze this B2B prospect and match them to the single most relevant RapidTech Labs offering.
Respond with a JSON object containing:
- businessModel: string
- summary: string (2-3 crisp sentences)
- techGaps: string[] (up to 5 observable gaps or modernization opportunities)
- painPoints: string[] (up to 5 likely operational pain points)
- personalizationHooks: string[] (up to 4 specific facts we can reference in outreach)
- matchedOffer: one of RAPIDCARE | PAPERGEN | RAPIDCHAT_AI | CUSTOM_WEBSITE | AI_SAAS | CUSTOM_ERP | ECOMMERCE | WHATSAPP_API
- matchConfidence: number between 0 and 1
- matchReason: string

Prospect Evidence:
${evidenceBlock}`;

    const { data: analysis, model } = await generateStructuredJson({
      model: env.GEMINI_MODEL_RESEARCH,
      systemInstruction: buildResearchSystemPrompt(),
      prompt,
      schema: ResearchAnalysisSchema,
      temperature: 0.25,
    });

    const wasNew = lead.status === "NEW";

    const updated = await prisma.lead.update({
      where: { id: lead.id },
      data: {
        researchScrapedAt: scraped ? new Date() : lead.researchScrapedAt,
        researchScraperUsed: scraped?.scraperUsed ?? null,
        researchWebsiteTitle: scraped?.title?.slice(0, 300) ?? null,
        researchBusinessModel: analysis.businessModel,
        researchTechStackHints: scraped?.techStackHints ?? [],
        researchTechGaps: analysis.techGaps,
        researchPainPoints: analysis.painPoints,
        researchPersonalizationHooks: analysis.personalizationHooks,
        researchSummary: analysis.summary,
        researchMatchedOffer: preferredOffer ?? analysis.matchedOffer,
        researchMatchConfidence: analysis.matchConfidence,
        researchMatchReason: analysis.matchReason,
        researchRawSnippet: scraped?.textSnippet.slice(0, 2500) ?? null,
        status: wasNew ? "RESEARCHED" : lead.status,
      },
    });

    if (wasNew) {
      await prisma.campaign.update({
        where: { id: lead.campaignId },
        data: { metricsResearched: { increment: 1 } },
      });
    }

    logger.info(
      {
        leadId,
        model,
        scraper: scraped?.scraperUsed ?? "NONE",
        matchedOffer: updated.researchMatchedOffer,
        confidence: analysis.matchConfidence,
      },
      "Lead AI research completed"
    );

    return updated;
  }

  public async generateOutreachSequence(leadId: string): Promise<{
    leadId: string;
    draftsCreated: number;
    approvalRequired: boolean;
    messageIds: string[];
  }> {
    let lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) {
      throw new Error(`Lead not found: ${leadId}`);
    }

    const dnd = await checkDndStatus({
      email: lead.contactEmail,
      phoneE164: lead.contactPhoneE164,
      domain: lead.normalizedDomain,
    });
    if (dnd.blocked) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: "DND_SKIPPED" },
      });
      return {
        leadId,
        draftsCreated: 0,
        approvalRequired: true,
        messageIds: [],
      };
    }

    if (!lead.researchMatchedOffer || !lead.researchSummary) {
      lead = await this.researchLead(leadId);
    }

    const campaign = await prisma.campaign.findUnique({
      where: { id: lead.campaignId },
    });
    if (!campaign) {
      throw new Error(`Campaign not found for lead ${leadId}`);
    }

    const effectiveMode = campaign.modeOverride ?? env.MODE;
    const approvalRequired = effectiveMode === "APPROVAL";
    const initialStatus = approvalRequired ? "PENDING_APPROVAL" : "APPROVED";

    const activeChannels = asStringArray(lead.activeChannels) as ChannelType[];
    const includeEmail =
      activeChannels.includes("EMAIL") && Boolean(lead.contactEmail);
    const includeWhatsApp =
      activeChannels.includes("WHATSAPP") &&
      Boolean(lead.contactWhatsapp ?? lead.contactPhoneE164);

    if (!includeEmail && !includeWhatsApp) {
      logger.info({ leadId }, "No actionable channel on lead; skipping drafts");
      return { leadId, draftsCreated: 0, approvalRequired, messageIds: [] };
    }

    const matchedOffer: OfferKey = lead.researchMatchedOffer ?? "CUSTOM_WEBSITE";
    const configuredDays = asNumberArray(campaign.followupDays);
    const followupDays =
      configuredDays.length >= 3
        ? configuredDays
        : [0, env.FOLLOWUP_DELAY_STEP_1_DAYS, env.FOLLOWUP_DELAY_STEP_2_DAYS];

    const systemInstruction = buildSequenceSystemPrompt({
      language: lead.language as SupportedLanguage,
      culturalTone:
        lead.culturalTone ?? "Polite, concise, value-driven B2B tone",
      matchedOffer,
      regime: lead.complianceRegime,
      includeEmail,
      includeWhatsApp,
      followupDays,
    });

    const prompt = `Generate a personalized 3-step B2B outreach sequence in JSON format:
{
  "emailSequence": [{ "stepIndex": 0|1|2, "dayOffset": number, "subject": string, "bodyText": string }],
  "whatsappSequence": [{ "stepIndex": 0|1|2, "dayOffset": number, "templateName": string, "templateParams": string[], "bodyText": string }]
}

Prospect Details:
- Company: ${lead.companyName}
- Contact: ${lead.contactFullName ?? "Team"} (${lead.contactTitle ?? "Decision Maker"})
- Country/City: ${[lead.city, lead.country].filter(Boolean).join(", ")}
- Industry: ${lead.industry ?? "Business"}
- Business Model: ${lead.researchBusinessModel ?? "N/A"}
- Summary: ${lead.researchSummary ?? "N/A"}
- Tech Gaps: ${asStringArray(lead.researchTechGaps).join("; ") || "None identified"}
- Pain Points: ${asStringArray(lead.researchPainPoints).join("; ") || "Manual operations & growth scaling"}
- Personalization Hooks: ${asStringArray(lead.researchPersonalizationHooks).join("; ") || "N/A"}
- Matched Offer: ${RAPIDTECH_OFFERINGS[matchedOffer].name}
- Why Matched: ${lead.researchMatchReason ?? "Strong fit for RapidTech Labs offering"}
- Day Offsets: [${followupDays.slice(0, 3).join(", ")}]
- Sender Name: ${env.FOUNDER_NAME}`;

    const { data: sequence, model } = await generateStructuredJson({
      model: env.GEMINI_MODEL_RESEARCH,
      systemInstruction,
      prompt,
      schema: OutreachSequenceSchema,
      temperature: 0.45,
    });

    const createdIds: string[] = [];

    if (includeEmail && lead.contactEmail) {
      for (const step of sequence.emailSequence.slice(0, 3)) {
        const exists = await prisma.messageLog.findFirst({
          where: {
            leadId: lead.id,
            channel: "EMAIL",
            direction: "OUTBOUND",
            sequenceStep: step.stepIndex,
            status: { notIn: ["CANCELLED", "REJECTED", "FAILED"] },
          },
          select: { id: true },
        });
        if (exists) continue;

        const compliant = ensureCompliantEmailBody({
          bodyText: step.bodyText,
          language: lead.language as SupportedLanguage,
          unsubscribeToken: lead.unsubscribeToken,
          requiresPhysicalAddressFooter: lead.complianceRequiresAddressFooter,
        });

        const msg = await prisma.messageLog.create({
          data: {
            leadId: lead.id,
            campaignId: lead.campaignId,
            channel: "EMAIL",
            direction: "OUTBOUND",
            sequenceStep: step.stepIndex,
            language: lead.language,
            subject: step.subject.slice(0, 300),
            bodyText: compliant.bodyText,
            bodyHtml: compliant.bodyHtml,
            whatsappTemplateParams: [],
            recipientAddress: lead.contactEmail,
            provider: env.EMAIL_PROVIDER,
            status: initialStatus,
            approvalRequired,
            complianceRegime: lead.complianceRegime,
            complianceOptOutIncluded: compliant.optOutIncluded,
            complianceAddressIncluded: compliant.addressIncluded,
            complianceDndClear: true,
            complianceInBusinessHours: false,
            complianceTimezone: lead.timezone,
            aiMetadata: {
              model,
              promptVersion: "v1.0-localized",
            },
          },
          select: { id: true },
        });
        createdIds.push(msg.id);
      }
    }

    const waRecipient = lead.contactWhatsapp ?? lead.contactPhoneE164;
    if (includeWhatsApp && waRecipient) {
      const templatePrefix = campaign.whatsappTemplatePrefix?.trim() || "rtl";
      for (const step of sequence.whatsappSequence.slice(0, 3)) {
        const exists = await prisma.messageLog.findFirst({
          where: {
            leadId: lead.id,
            channel: "WHATSAPP",
            direction: "OUTBOUND",
            sequenceStep: step.stepIndex,
            status: { notIn: ["CANCELLED", "REJECTED", "FAILED"] },
          },
          select: { id: true },
        });
        if (exists) continue;

        const compliantText = ensureCompliantWhatsAppBody(
          step.bodyText,
          lead.language as SupportedLanguage
        );
        const normalizedTemplateName =
          step.templateName
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, "_")
            .replace(/^_+|_+$/g, "") ||
          `${templatePrefix}_${matchedOffer.toLowerCase()}_step${step.stepIndex + 1}_${lead.language}`;

        const msg = await prisma.messageLog.create({
          data: {
            leadId: lead.id,
            campaignId: lead.campaignId,
            channel: "WHATSAPP",
            direction: "OUTBOUND",
            sequenceStep: step.stepIndex,
            language: lead.language,
            bodyText: compliantText,
            whatsappTemplateName: normalizedTemplateName.slice(0, 120),
            whatsappTemplateParams: step.templateParams,
            recipientAddress: waRecipient,
            provider: "META_WHATSAPP",
            status: initialStatus,
            approvalRequired,
            complianceRegime: lead.complianceRegime,
            complianceOptOutIncluded: true,
            complianceAddressIncluded: false,
            complianceDndClear: true,
            complianceInBusinessHours: false,
            complianceTimezone: lead.timezone,
            aiMetadata: {
              model,
              promptVersion: "v1.0-localized",
            },
          },
          select: { id: true },
        });
        createdIds.push(msg.id);
      }
    }

    if (createdIds.length > 0) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: "DRAFT_READY" },
      });
      await prisma.campaign.update({
        where: { id: lead.campaignId },
        data: { metricsDrafted: { increment: createdIds.length } },
      });
    }

    logger.info(
      {
        leadId,
        draftsCreated: createdIds.length,
        approvalRequired,
        language: lead.language,
      },
      "Outreach 3-step sequence drafts generated"
    );

    return {
      leadId,
      draftsCreated: createdIds.length,
      approvalRequired,
      messageIds: createdIds,
    };
  }

  public async processCampaignBatch(
    campaignId: string,
    limit: number = 10,
    generateDrafts: boolean = true
  ): Promise<ResearchBatchResult> {
    const leads = await prisma.lead.findMany({
      where: {
        campaignId,
        status: { in: generateDrafts ? ["NEW", "RESEARCHED"] : ["NEW"] },
      },
      orderBy: { createdAt: "asc" },
      take: Math.min(limit, 50),
      select: { id: true, status: true },
    });

    const result: ResearchBatchResult = {
      campaignId,
      processed: leads.length,
      succeeded: 0,
      failed: 0,
      skippedDnd: 0,
      draftsCreated: 0,
      errors: [],
    };

    for (const lead of leads) {
      try {
        if (lead.status === "NEW") {
          await this.researchLead(lead.id);
        }
        if (generateDrafts) {
          const draftRes = await this.generateOutreachSequence(lead.id);
          if (draftRes.draftsCreated === 0) {
            const refreshed = await prisma.lead.findUnique({
              where: { id: lead.id },
              select: { status: true },
            });
            if (refreshed?.status === "DND_SKIPPED") {
              result.skippedDnd++;
            }
          }
          result.draftsCreated += draftRes.draftsCreated;
        }
        result.succeeded++;
      } catch (err) {
        result.failed++;
        const message = err instanceof Error ? err.message : String(err);
        logger.error(
          { campaignId, leadId: lead.id, err },
          "Batch research failed for lead"
        );
        result.errors.push({ leadId: lead.id, message });
      }
    }

    return result;
  }
}
