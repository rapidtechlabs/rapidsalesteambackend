import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { mapLead } from "../../db/mappers";
import { scheduleMessageInBusinessHours } from "../../queues/outreach.queue";
import type { DiscoverySource, OfferKey } from "../../types/domain";
import { isGeminiConfigured } from "../research/geminiClient";
import { ResearchService } from "../research/research.service";
import { verifyEmailAddress } from "./emailVerifier.service";
import { LeadDiscoveryService } from "./leadDiscovery.service";
import { scoreB2BLead, type LeadScoreBreakdown } from "./leadScoring.service";
import { SmartFinderService } from "./smartFinder.service";

export interface B2BLeadGenInput {
  countries: string[];
  cities?: string[];
  industries: string[];
  companySizes?: string[];
  jobTitles?: string[];
  keywords?: string[];
  domainTld?: string; // e.g., ".it", ".co.uk", ".ca", ".au"
  preferredOffer?: OfferKey;
  sources: DiscoverySource[];
  maxLeads: number;
  verifyEmails: boolean;
  scoreWithAi: boolean;
  autoResearch: boolean;
  autoQueueEmailOutreach: boolean;
  minScoreForOutreach: number;
}

const DEFAULT_DECISION_MAKERS = [
  "CEO",
  "Founder",
  "Co-Founder",
  "CTO",
  "Managing Director",
  "Director",
  "VP Engineering",
  "Owner",
];

function mergeRawField(
  existing: Prisma.JsonValue | null,
  patch: Record<string, unknown>
): Prisma.InputJsonValue {
  const base =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};
  return { ...base, ...patch } as Prisma.InputJsonValue;
}

export class B2BLeadGenService {
  private readonly discoveryService: LeadDiscoveryService;
  private readonly smartFinder: SmartFinderService;
  private readonly researchService: ResearchService;

  constructor(
    discoveryService: LeadDiscoveryService = new LeadDiscoveryService(),
    smartFinder: SmartFinderService = new SmartFinderService(),
    researchService: ResearchService = new ResearchService()
  ) {
    this.discoveryService = discoveryService;
    this.smartFinder = smartFinder;
    this.researchService = researchService;
  }

  /**
   * Runs email verification (syntax + DNS MX + ZeroBounce/Hunter if configured)
   * and AI lead scoring (0-100) for a single lead, persisting both to MySQL.
   */
  public async verifyAndScoreLead(
    leadId: string,
    useGemini: boolean = true
  ): Promise<{
    lead: ReturnType<typeof mapLead>;
    emailVerification: Awaited<ReturnType<typeof verifyEmailAddress>> | null;
    leadScore: LeadScoreBreakdown;
  }> {
    let lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) {
      throw new Error(`Lead not found: ${leadId}`);
    }

    let emailVerification: Awaited<ReturnType<typeof verifyEmailAddress>> | null =
      null;

    if (lead.contactEmail) {
      emailVerification = await verifyEmailAddress(lead.contactEmail);
      lead = await prisma.lead.update({
        where: { id: lead.id },
        data: {
          contactEmailVerified: emailVerification.verified,
          contactEmailStatus: emailVerification.status.toLowerCase(),
          rawEnrichment: mergeRawField(lead.rawEnrichment, {
            emailVerification: {
              ...emailVerification,
              verifiedAt: new Date().toISOString(),
            },
          }),
        },
      });
    }

    const leadScore = await scoreB2BLead(lead, useGemini);

    const updated = await prisma.lead.update({
      where: { id: lead.id },
      data: {
        rawEnrichment: mergeRawField(lead.rawEnrichment, { leadScore }),
      },
    });

    return {
      lead: mapLead(updated),
      emailVerification,
      leadScore,
    };
  }

  /**
   * Full end-to-end AI-powered B2B Lead Generation pipeline:
   * 1. Discover global decision-makers (CEO/Founder/CTO) filtered by country,
   *    industry, company size, job title, and optional domain TLD (e.g., .it).
   * 2. Enrich missing emails/WhatsApp/socials from public business websites.
   * 3. Verify emails via authorized service (DNS MX + ZeroBounce / Hunter.io).
   * 4. Run Gemini website research + AI Lead Scoring (0-100, HOT/WARM/COLD).
   * 5. Optionally generate & queue compliant email outreach (respects MODE,
   *    GDPR/CAN-SPAM/AU_PRIVACY footers, opt-out lines, and global DND).
   */
  public async generateB2BLeads(input: B2BLeadGenInput) {
    const jobTitles =
      input.jobTitles && input.jobTitles.length > 0
        ? input.jobTitles
        : DEFAULT_DECISION_MAKERS;

    const normalizedTld = input.domainTld
      ? input.domainTld.trim().toLowerCase().replace(/^\.?/, ".")
      : undefined;

    const keywords = [
      ...(input.keywords ?? []),
      ...(normalizedTld ? [`site:${normalizedTld}`] : []),
    ];

    const campaign = await prisma.campaign.create({
      data: {
        name: `B2B LeadGen: ${input.industries.slice(0, 2).join(", ")} — ${input.countries.slice(0, 3).join(", ")}`,
        description: `Global B2B Lead Generation (${jobTitles.slice(0, 4).join(", ")})${normalizedTld ? ` · TLD ${normalizedTld}` : ""}`,
        status: "ACTIVE",
        targetCountries: input.countries,
        targetCities: input.cities ?? [],
        targetIndustries: input.industries,
        targetCompanySizes: input.companySizes ?? [],
        targetKeywords: keywords,
        targetJobTitles: jobTitles,
        preferredOffer: input.preferredOffer ?? null,
        discoverySources: input.sources,
        maxLeads: Math.min(input.maxLeads, 50),
        outreachChannels: ["EMAIL"],
        maxSequenceSteps: 3,
        followupDays: [0, 3, 7],
      },
    });

    const discovery = await this.discoveryService.discoverForCampaign(
      campaign.id,
      Math.min(input.maxLeads, 50)
    );

    const stats = {
      contactsEnriched: 0,
      emailsVerified: 0,
      emailsMxValid: 0,
      emailsInvalid: 0,
      hotLeads: 0,
      warmLeads: 0,
      coldLeads: 0,
      researched: 0,
      outreachDraftsQueued: 0,
      outreachScheduled: 0,
      geminiConfigured: isGeminiConfigured(),
      verificationProvider: env.ZEROBOUNCE_API_KEY
        ? "ZEROBOUNCE"
        : env.HUNTER_API_KEY
          ? "HUNTER"
          : "DNS_MX_FREE",
      mode: env.MODE,
    };

    const qualifiedIds: string[] = [];

    for (const leadId of discovery.insertedLeadIds) {
      try {
        // Step 2: Public website enrichment if email or WhatsApp is missing
        const initial = await prisma.lead.findUnique({ where: { id: leadId } });
        if (!initial) continue;

        if (!initial.contactEmail && initial.website) {
          const enrichRes = await this.smartFinder.enrichLeadFromWebsite(leadId);
          if (enrichRes.enriched) stats.contactsEnriched++;
        }

        // Step 3: Optional AI Website Research (feeds richer signal to scorer)
        if (input.autoResearch && isGeminiConfigured()) {
          try {
            await this.researchService.researchLead(leadId);
            stats.researched++;
          } catch (err) {
            logger.warn({ leadId, err }, "B2B LeadGen research skipped");
          }
        }

        // Step 4: Authorized Email Verification + AI Lead Scoring
        const current = await prisma.lead.findUnique({ where: { id: leadId } });
        if (!current) continue;

        let verifiedOk = current.contactEmailVerified;
        if (input.verifyEmails && current.contactEmail) {
          const verifyRes = await verifyEmailAddress(current.contactEmail);
          verifiedOk = verifyRes.verified;
          if (verifyRes.verified) stats.emailsVerified++;
          else if (verifyRes.hasMxRecord) stats.emailsMxValid++;
          else stats.emailsInvalid++;

          await prisma.lead.update({
            where: { id: leadId },
            data: {
              contactEmailVerified: verifyRes.verified,
              contactEmailStatus: verifyRes.status.toLowerCase(),
              rawEnrichment: mergeRawField(current.rawEnrichment, {
                emailVerification: {
                  ...verifyRes,
                  verifiedAt: new Date().toISOString(),
                },
              }),
            },
          });
        }

        const refreshedForScore = await prisma.lead.findUnique({
          where: { id: leadId },
        });
        if (!refreshedForScore) continue;

        const leadScore = await scoreB2BLead(refreshedForScore, input.scoreWithAi);
        if (leadScore.tier === "HOT") stats.hotLeads++;
        else if (leadScore.tier === "WARM") stats.warmLeads++;
        else stats.coldLeads++;

        await prisma.lead.update({
          where: { id: leadId },
          data: {
            rawEnrichment: mergeRawField(refreshedForScore.rawEnrichment, {
              leadScore,
            }),
          },
        });

        qualifiedIds.push(leadId);

        // Step 5: Optional Compliant Automated Email Outreach
        if (
          input.autoQueueEmailOutreach &&
          leadScore.totalScore >= input.minScoreForOutreach &&
          refreshedForScore.contactEmail &&
          (verifiedOk || refreshedForScore.contactEmailStatus !== "invalid") &&
          isGeminiConfigured()
        ) {
          const draftRes = await this.researchService.generateOutreachSequence(leadId);
          stats.outreachDraftsQueued += draftRes.draftsCreated;

          // If running in AUTOPILOT mode, schedule Step 0 into BullMQ inside local 9-5
          if (!draftRes.approvalRequired && draftRes.messageIds.length > 0) {
            const step0 = await prisma.messageLog.findFirst({
              where: {
                id: { in: draftRes.messageIds },
                channel: "EMAIL",
                sequenceStep: 0,
                status: "APPROVED",
              },
            });
            if (step0) {
              await scheduleMessageInBusinessHours(step0);
              stats.outreachScheduled++;
            }
          }
        }
      } catch (err) {
        logger.error({ leadId, err }, "B2B LeadGen pipeline error on lead");
      }
    }

    const savedRows = await prisma.lead.findMany({
      where: { id: { in: qualifiedIds } },
      orderBy: { createdAt: "desc" },
    });

    const leads = savedRows
      .map(mapLead)
      .sort(
        (a, b) => (b.leadScore?.totalScore ?? 0) - (a.leadScore?.totalScore ?? 0)
      );

    return {
      campaignId: campaign.id,
      campaignName: campaign.name,
      discovery,
      stats,
      leads,
    };
  }

  /**
   * Lists saved qualified leads with multi-filter support and sorting by AI lead score.
   */
  public async listQualifiedLeads(filters: {
    country?: string;
    industry?: string;
    companySize?: string;
    jobTitle?: string;
    tier?: "HOT" | "WARM" | "COLD";
    verifiedOnly?: boolean;
    domainTld?: string;
    limit?: number;
  }) {
    const where: Prisma.LeadWhereInput = {};
    if (filters.country) {
      where.OR = [
        { country: { contains: filters.country } },
        { countryCode: filters.country.toUpperCase().slice(0, 2) },
      ];
    }
    if (filters.industry) where.industry = { contains: filters.industry };
    if (filters.companySize) where.companySize = filters.companySize;
    if (filters.jobTitle) where.contactTitle = { contains: filters.jobTitle };
    if (filters.verifiedOnly) where.contactEmailVerified = true;
    if (filters.domainTld) {
      where.normalizedDomain = {
        endsWith: filters.domainTld.toLowerCase().replace(/^\.?/, "."),
      };
    }

    const rows = await prisma.lead.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: Math.min(filters.limit ?? 100, 250),
    });

    let mapped = rows.map(mapLead);
    if (filters.tier) {
      mapped = mapped.filter((l) => l.leadScore?.tier === filters.tier);
    }

    mapped.sort(
      (a, b) => (b.leadScore?.totalScore ?? -1) - (a.leadScore?.totalScore ?? -1)
    );

    return mapped;
  }
}
