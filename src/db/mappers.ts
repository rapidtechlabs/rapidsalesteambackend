import type {
  Campaign,
  ConversationState,
  DndList,
  Lead,
  MessageLog,
  Prisma,
} from "@prisma/client";
import type {
  ChannelType,
  DiscoverySource,
  IntentType,
  OfferKey,
  SupportedLanguage,
} from "../types/domain";

function asStringArray(val: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is string => typeof item === "string");
}

function asNumberArray(val: Prisma.JsonValue | null | undefined): number[] {
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is number => typeof item === "number");
}

export interface ConversationTurnDto {
  role: "AGENT" | "PROSPECT" | "SYSTEM";
  channel: ChannelType;
  content: string;
  messageLogId?: string;
  detectedIntent?: IntentType;
  intentConfidence?: number;
  ragSourcesUsed?: string[];
  timestamp: string;
}

export interface IntentHistoryItemDto {
  intent: IntentType;
  confidence: number;
  timestamp: string;
}

export function asConversationHistory(
  val: Prisma.JsonValue | null | undefined
): ConversationTurnDto[] {
  if (!Array.isArray(val)) return [];
  return val as unknown as ConversationTurnDto[];
}

export function asIntentHistory(
  val: Prisma.JsonValue | null | undefined
): IntentHistoryItemDto[] {
  if (!Array.isArray(val)) return [];
  return val as unknown as IntentHistoryItemDto[];
}

export function mapCampaign(row: Campaign) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    status: row.status,
    targeting: {
      countries: asStringArray(row.targetCountries),
      cities: asStringArray(row.targetCities),
      industries: asStringArray(row.targetIndustries),
      companySizes: asStringArray(row.targetCompanySizes),
      keywords: asStringArray(row.targetKeywords),
      jobTitles: asStringArray(row.targetJobTitles),
      preferredOffer: (row.preferredOffer ?? undefined) as OfferKey | undefined,
    },
    discovery: {
      sources: asStringArray(row.discoverySources) as DiscoverySource[],
      maxLeads: row.maxLeads,
      apolloFilters: (row.apolloFilters ?? undefined) as
        | Record<string, unknown>
        | undefined,
      lastRunAt: row.lastDiscoveryAt?.toISOString(),
    },
    outreach: {
      channels: asStringArray(row.outreachChannels) as ChannelType[],
      modeOverride: row.modeOverride ?? undefined,
      maxSequenceSteps: row.maxSequenceSteps,
      followupDays: asNumberArray(row.followupDays),
      businessHourStart: row.businessHourStart,
      businessHourEnd: row.businessHourEnd,
      allowWeekends: row.allowWeekends,
      dailySendLimit: row.dailySendLimit,
      whatsappTemplatePrefix: row.whatsappTemplatePrefix ?? undefined,
    },
    metrics: {
      discovered: row.metricsDiscovered,
      deduplicatedSkipped: row.metricsDeduplicatedSkipped,
      dndSkipped: row.metricsDndSkipped,
      researched: row.metricsResearched,
      drafted: row.metricsDrafted,
      contacted: row.metricsContacted,
      replied: row.metricsReplied,
      interested: row.metricsInterested,
      booked: row.metricsBooked,
      unsubscribed: row.metricsUnsubscribed,
    },
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapLead(row: Lead) {
  return {
    id: row.id,
    campaignId: row.campaignId,
    source: row.source,
    externalIds: {
      apolloId: row.apolloId ?? undefined,
      apolloOrganizationId: row.apolloOrganizationId ?? undefined,
      googlePlaceId: row.googlePlaceId ?? undefined,
    },
    dedupeHash: row.dedupeHash,
    companyName: row.companyName,
    website: row.website ?? undefined,
    normalizedDomain: row.normalizedDomain ?? undefined,
    industry: row.industry ?? undefined,
    companySize: row.companySize ?? undefined,
    employeeCount: row.employeeCount ?? undefined,
    description: row.description ?? undefined,
    rating: row.rating ?? undefined,
    reviewCount: row.reviewCount ?? undefined,
    contact: {
      firstName: row.contactFirstName ?? undefined,
      lastName: row.contactLastName ?? undefined,
      fullName: row.contactFullName ?? undefined,
      title: row.contactTitle ?? undefined,
      email: row.contactEmail ?? undefined,
      emailVerified: row.contactEmailVerified,
      emailStatus: row.contactEmailStatus ?? undefined,
      phoneRaw: row.contactPhoneRaw ?? undefined,
      phoneE164: row.contactPhoneE164 ?? undefined,
      whatsappNumber: row.contactWhatsapp ?? undefined,
      linkedinUrl: row.contactLinkedinUrl ?? undefined,
    },
    geo: {
      country: row.country ?? undefined,
      countryCode: row.countryCode ?? undefined,
      state: row.state ?? undefined,
      city: row.city ?? undefined,
      address: row.address ?? undefined,
      timezone: row.timezone,
      language: row.language as SupportedLanguage,
      culturalTone: row.culturalTone ?? undefined,
      localeConfidence: row.localeConfidence,
    },
    research: {
      scrapedAt: row.researchScrapedAt?.toISOString(),
      scraperUsed: (row.researchScraperUsed ?? undefined) as
        | "JINA"
        | "CHEERIO"
        | undefined,
      websiteTitle: row.researchWebsiteTitle ?? undefined,
      businessModel: row.researchBusinessModel ?? undefined,
      techStackHints: asStringArray(row.researchTechStackHints),
      techGaps: asStringArray(row.researchTechGaps),
      painPoints: asStringArray(row.researchPainPoints),
      personalizationHooks: asStringArray(row.researchPersonalizationHooks),
      summary: row.researchSummary ?? undefined,
      matchedOffer: (row.researchMatchedOffer ?? undefined) as
        | OfferKey
        | undefined,
      matchConfidence: row.researchMatchConfidence ?? undefined,
      matchReason: row.researchMatchReason ?? undefined,
    },
    status: row.status,
    activeChannels: asStringArray(row.activeChannels) as ChannelType[],
    sequenceStep: row.sequenceStep,
    nextFollowupAt: row.nextFollowupAt?.toISOString(),
    lastContactedAt: row.lastContactedAt?.toISOString(),
    lastRepliedAt: row.lastRepliedAt?.toISOString(),
    assignedInboxId: row.assignedInboxId ?? undefined,
    compliance: {
      regime: row.complianceRegime,
      requiresExplicitOptOutLine: row.complianceRequiresOptOutLine,
      requiresPhysicalAddressFooter: row.complianceRequiresAddressFooter,
      gdprLegitimateInterestBasis: row.complianceGdprLegitInterest,
      whatsappOptInStatus: row.complianceWhatsappOptIn,
      dndCheckedAt: row.complianceDndCheckedAt?.toISOString(),
      unsubscribedAt: row.complianceUnsubscribedAt?.toISOString(),
    },
    leadScore:
      row.rawEnrichment &&
      typeof row.rawEnrichment === "object" &&
      "leadScore" in (row.rawEnrichment as Record<string, unknown>)
        ? ((row.rawEnrichment as Record<string, unknown>).leadScore as {
            totalScore: number;
            deterministicScore: number;
            aiScore: number;
            tier: "HOT" | "WARM" | "COLD";
            reasons: string[];
            scoredWithGemini: boolean;
            scoredAt: string;
          })
        : undefined,
    emailVerification:
      row.rawEnrichment &&
      typeof row.rawEnrichment === "object" &&
      "emailVerification" in (row.rawEnrichment as Record<string, unknown>)
        ? ((row.rawEnrichment as Record<string, unknown>).emailVerification as {
            status: string;
            provider: string;
            verified: boolean;
            isRoleBased: boolean;
            hasMxRecord: boolean;
            reason?: string;
          })
        : undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapMessageLog(
  row: MessageLog & { lead?: Lead | null }
) {
  return {
    id: row.id,
    leadId: row.lead ? mapLead(row.lead) : row.leadId,
    campaignId: row.campaignId,
    channel: row.channel,
    direction: row.direction,
    sequenceStep: row.sequenceStep,
    language: row.language as SupportedLanguage,
    subject: row.subject ?? undefined,
    bodyText: row.bodyText,
    bodyHtml: row.bodyHtml ?? undefined,
    whatsappTemplateName: row.whatsappTemplateName ?? undefined,
    whatsappTemplateParams: asStringArray(row.whatsappTemplateParams),
    senderInboxId: row.senderInboxId ?? undefined,
    senderEmail: row.senderEmail ?? undefined,
    senderDomain: row.senderDomain ?? undefined,
    recipientAddress: row.recipientAddress,
    provider: row.provider,
    providerMessageId: row.providerMessageId ?? undefined,
    inReplyToMessageId: row.inReplyToMessageId ?? undefined,
    bullJobId: row.bullJobId ?? undefined,
    status: row.status,
    approvalRequired: row.approvalRequired,
    approvedBy: row.approvedBy ?? undefined,
    approvedAt: row.approvedAt?.toISOString(),
    scheduledFor: row.scheduledFor?.toISOString(),
    sentAt: row.sentAt?.toISOString(),
    deliveredAt: row.deliveredAt?.toISOString(),
    readAt: row.readAt?.toISOString(),
    failedAt: row.failedAt?.toISOString(),
    errorMessage: row.errorMessage ?? undefined,
    retryCount: row.retryCount,
    complianceSnapshot: {
      regime: row.complianceRegime,
      optOutLineIncluded: row.complianceOptOutIncluded,
      physicalAddressIncluded: row.complianceAddressIncluded,
      dndVerifiedClear: row.complianceDndClear,
      sentWithinBusinessHours: row.complianceInBusinessHours,
      recipientTimezone: row.complianceTimezone,
    },
    aiMetadata: (row.aiMetadata ?? undefined) as
      | Record<string, unknown>
      | undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapConversationState(
  row: ConversationState & { lead?: Lead | null }
) {
  return {
    id: row.id,
    leadId: row.lead ? mapLead(row.lead) : row.leadId,
    campaignId: row.campaignId,
    activeChannel: row.activeChannel,
    language: row.language as SupportedLanguage,
    history: asConversationHistory(row.history),
    currentIntent: row.currentIntent,
    intentHistory: asIntentHistory(row.intentHistory),
    qualificationScore: row.qualificationScore,
    proposedOffer: (row.proposedOffer ?? undefined) as OfferKey | undefined,
    estimatedBudgetRange: row.estimatedBudgetRange ?? undefined,
    estimatedTimeline: row.estimatedTimeline ?? undefined,
    objectionsRaised: asStringArray(row.objectionsRaised),
    questionsAnswered: asStringArray(row.questionsAnswered),
    bookingLinkSent: row.bookingLinkSent,
    bookingLinkSentAt: row.bookingLinkSentAt?.toISOString(),
    callBooked: row.callBooked,
    escalatedToOwner: row.escalatedToOwner,
    escalatedAt: row.escalatedAt?.toISOString(),
    escalationReason: row.escalationReason ?? undefined,
    paused: row.paused,
    pausedReason: row.pausedReason ?? undefined,
    humanTakeover: row.humanTakeover,
    aiReplyCount: row.aiReplyCount,
    maxAiReplies: row.maxAiReplies,
    summary: row.summary ?? undefined,
    lastMessageAt: row.lastMessageAt?.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapDndEntry(row: DndList) {
  return {
    id: row.id,
    identifierType: row.identifierType,
    identifierValue: row.identifierValue,
    scope: row.scope,
    reason: row.reason,
    sourceChannel: row.sourceChannel ?? undefined,
    leadId: row.leadId ?? undefined,
    campaignId: row.campaignId ?? undefined,
    originalMessage: row.originalMessage ?? undefined,
    addedBy: row.addedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export { asStringArray, asNumberArray };
