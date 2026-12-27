import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/database";
import { logger } from "../../config/logger";
import { asStringArray, mapLead } from "../../db/mappers";
import type {
  ChannelType,
  DiscoverySource,
  OfferKey,
} from "../../types/domain";
import { isGeminiConfigured } from "../research/geminiClient";
import { ResearchService } from "../research/research.service";
import { extractContactsFromWebsite } from "./contactEnricher.service";
import { LeadDiscoveryService } from "./leadDiscovery.service";

export interface InterestPreset {
  key: OfferKey;
  label: string;
  tagline: string;
  industries: string[];
  keywords: string[];
  jobTitles: string[];
  companySizes: string[];
}

export const INTEREST_PRESETS: InterestPreset[] = [
  {
    key: "RAPIDCARE",
    label: "RapidCare (Clinics & Hospitals)",
    tagline: "Multi-specialty clinics, hospitals, dental & diagnostic centers",
    industries: ["hospitals", "clinics", "dental clinic", "diagnostic center"],
    keywords: ["private hospital", "specialty clinic", "medical center"],
    jobTitles: ["Medical Director", "Founder", "Owner", "CEO", "Hospital Administrator"],
    companySizes: ["11-50", "51-200", "201-500"],
  },
  {
    key: "PAPERGEN",
    label: "PaperGen (Coaching & Education)",
    tagline: "Coaching institutes, academies, test-prep centers & schools",
    industries: ["coaching institute", "education", "academy", "school"],
    keywords: ["JEE NEET coaching", "test prep", "tuition classes", "training institute"],
    jobTitles: ["Founder", "Director", "Principal", "Owner", "Co-Founder"],
    companySizes: ["1-10", "11-50", "51-200"],
  },
  {
    key: "CUSTOM_ERP",
    label: "Custom ERP (B2B & Operations)",
    tagline: "Manufacturers, wholesalers, distributors & multi-branch retail",
    industries: ["manufacturing", "wholesale", "distributor", "logistics"],
    keywords: ["supplier", "industrial", "trading company", "supply chain"],
    jobTitles: ["Managing Director", "CEO", "Operations Director", "Founder", "Owner"],
    companySizes: ["11-50", "51-200", "201-500"],
  },
  {
    key: "WHATSAPP_API",
    label: "WhatsApp Business API Automation",
    tagline: "Real estate, clinics, auto dealerships, salons & hospitality",
    industries: ["real estate", "hospitality", "automobile dealer", "clinic"],
    keywords: ["property developer", "car dealership", "boutique hotel"],
    jobTitles: ["Founder", "Owner", "Sales Head", "Marketing Director", "CEO"],
    companySizes: ["1-10", "11-50", "51-200"],
  },
  {
    key: "ECOMMERCE",
    label: "Custom E-Commerce Platforms",
    tagline: "D2C brands, jewelry, apparel, electronics & specialty retail",
    industries: ["ecommerce", "retail", "jewelry store", "fashion brand"],
    keywords: ["D2C brand", "online store", "retail chain"],
    jobTitles: ["Founder", "Co-Founder", "CEO", "E-Commerce Head", "Owner"],
    companySizes: ["1-10", "11-50", "51-200"],
  },
  {
    key: "RAPIDCHAT_AI",
    label: "RapidChat AI (24/7 AI Support/Sales)",
    tagline: "SaaS, digital agencies, travel companies & high-inquiry SMBs",
    industries: ["saas", "digital agency", "travel agency", "consulting"],
    keywords: ["B2B software", "marketing agency", "tour operator"],
    jobTitles: ["Founder", "CEO", "CTO", "Head of Growth", "Co-Founder"],
    companySizes: ["1-10", "11-50", "51-200"],
  },
  {
    key: "AI_SAAS",
    label: "Custom AI SaaS Development",
    tagline: "Funded startups, founders & product companies building AI MVPs",
    industries: ["startup", "fintech", "healthtech", "edtech", "software"],
    keywords: ["AI startup", "SaaS founder", "tech startup"],
    jobTitles: ["Founder", "Co-Founder", "CTO", "VP Engineering", "CEO"],
    companySizes: ["1-10", "11-50", "51-200"],
  },
  {
    key: "CUSTOM_WEBSITE",
    label: "Custom Business Websites",
    tagline: "Law firms, CA firms, architects, consultants & growing SMBs",
    industries: ["law firm", "architecture firm", "accounting firm", "consulting"],
    keywords: ["chartered accountant", "interior designer", "business consultant"],
    jobTitles: ["Partner", "Founder", "Owner", "Managing Director", "Principal"],
    companySizes: ["1-10", "11-50"],
  },
];

export interface SmartFinderInput {
  offerKey?: OfferKey;
  customInterest?: string;
  country: string;
  city?: string;
  customKeywords?: string[];
  sources: DiscoverySource[];
  maxLeads: number;
  autoEnrichContacts: boolean;
  autoResearch: boolean;
}

export class SmartFinderService {
  private readonly discoveryService: LeadDiscoveryService;
  private readonly researchService: ResearchService;

  constructor(
    discoveryService: LeadDiscoveryService = new LeadDiscoveryService(),
    researchService: ResearchService = new ResearchService()
  ) {
    this.discoveryService = discoveryService;
    this.researchService = researchService;
  }

  /**
   * 1-Click Enrichment for a single existing lead: scans its website (and /contact, /about)
   * to pull business email, WhatsApp links/numbers, and social profiles directly into MySQL.
   */
  public async enrichLeadFromWebsite(leadId: string) {
    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) {
      throw new Error(`Lead not found: ${leadId}`);
    }
    if (!lead.website) {
      return {
        lead: mapLead(lead),
        enriched: false,
        extracted: null,
        message: "Lead has no website URL to scan.",
      };
    }

    const extracted = await extractContactsFromWebsite(
      lead.website,
      lead.countryCode ?? undefined
    );
    if (!extracted) {
      return {
        lead: mapLead(lead),
        enriched: false,
        extracted: null,
        message: "Website could not be reached or was blocked.",
      };
    }

    const activeChannels = new Set<ChannelType>(
      asStringArray(lead.activeChannels) as ChannelType[]
    );
    const updateData: Prisma.LeadUpdateInput = {};

    // Populate email only if missing (and not colliding with another lead)
    if (!lead.contactEmail && extracted.bestEmail) {
      const emailTaken = await prisma.lead.findUnique({
        where: { contactEmail: extracted.bestEmail },
        select: { id: true },
      });
      if (!emailTaken) {
        updateData.contactEmail = extracted.bestEmail;
        updateData.contactEmailStatus = "scraped_from_website";
        activeChannels.add("EMAIL");
      }
    }

    // Populate WhatsApp number from wa.me link if found
    const bestWa = extracted.whatsappNumbers[0];
    if (!lead.contactWhatsapp && bestWa) {
      updateData.contactWhatsapp = bestWa;
      activeChannels.add("WHATSAPP");
    }

    if (!lead.contactPhoneE164 && extracted.phones[0]) {
      const phoneTaken = await prisma.lead.findUnique({
        where: { contactPhoneE164: extracted.phones[0] },
        select: { id: true },
      });
      if (!phoneTaken) {
        updateData.contactPhoneE164 = extracted.phones[0];
      }
    }

    if (!lead.contactLinkedinUrl && extracted.socialLinks.linkedin) {
      updateData.contactLinkedinUrl = extracted.socialLinks.linkedin;
    }

    // Store full extracted socials, extra emails, and WhatsApp links in rawEnrichment
    const existingRaw =
      lead.rawEnrichment && typeof lead.rawEnrichment === "object"
        ? (lead.rawEnrichment as Record<string, unknown>)
        : {};

    updateData.activeChannels = [...activeChannels];
    updateData.rawEnrichment = {
      ...existingRaw,
      websiteContactEnrichment: {
        scannedAt: new Date().toISOString(),
        pagesScanned: extracted.pagesScanned,
        allEmails: extracted.emails,
        whatsappLinks: extracted.whatsappLinks,
        whatsappNumbers: extracted.whatsappNumbers,
        phones: extracted.phones,
        socialLinks: extracted.socialLinks,
        pageTitle: extracted.pageTitle,
        metaDescription: extracted.metaDescription,
      },
    } as Prisma.InputJsonValue;

    const updated = await prisma.lead.update({
      where: { id: lead.id },
      data: updateData,
    });

    return {
      lead: mapLead(updated),
      enriched: true,
      extracted,
      message: `Scanned ${extracted.pagesScanned.length} page(s): found ${extracted.emails.length} email(s), ${extracted.whatsappNumbers.length} WhatsApp number(s).`,
    };
  }

  /**
   * 1-Click Smart Lead Finder:
   * 1. Creates a targeted campaign from the selected RapidTech Labs interest preset.
   * 2. Discovers matching businesses from Google Places / Apollo.io.
   * 3. Scans each new lead's website to extract public emails, WhatsApp links & social profiles.
   * 4. Optionally runs Gemini AI research & generates personalized pain points / offer matches.
   */
  public async findAndEnrichClients(input: SmartFinderInput) {
    const preset = input.offerKey
      ? INTEREST_PRESETS.find((p) => p.key === input.offerKey)
      : undefined;

    const industries = input.customInterest?.trim()
      ? [input.customInterest.trim()]
      : (preset?.industries ?? ["business"]);

    const keywords = [
      ...(preset?.keywords ?? []),
      ...(input.customKeywords ?? []),
    ].filter(Boolean);

    const locationLabel = [input.city, input.country].filter(Boolean).join(", ");
    const offerLabel = preset?.label ?? input.customInterest ?? "Custom Search";

    const campaign = await prisma.campaign.create({
      data: {
        name: `Finder: ${offerLabel} — ${locationLabel}`,
        description: "Auto-created via 1-Click Smart Lead Finder",
        status: "ACTIVE",
        targetCountries: [input.country],
        targetCities: input.city ? [input.city] : [],
        targetIndustries: industries,
        targetCompanySizes: preset?.companySizes ?? [],
        targetKeywords: keywords,
        targetJobTitles: preset?.jobTitles ?? [
          "Founder",
          "CEO",
          "Director",
          "Owner",
        ],
        preferredOffer: input.offerKey ?? null,
        discoverySources: input.sources,
        maxLeads: Math.min(input.maxLeads, 50),
        outreachChannels: ["EMAIL", "WHATSAPP"],
        maxSequenceSteps: 3,
        followupDays: [0, 3, 7],
      },
    });

    const discovery = await this.discoveryService.discoverForCampaign(
      campaign.id,
      Math.min(input.maxLeads, 50)
    );

    let emailsExtractedCount = 0;
    let whatsappExtractedCount = 0;
    let researchedCount = 0;
    const researchErrors: Array<{ leadId: string; message: string }> = [];

    const enrichSummaryByLead: Record<
      string,
      {
        emailsFound: string[];
        whatsappLinks: string[];
        socialLinks: Record<string, string | undefined>;
      }
    > = {};

    for (const leadId of discovery.insertedLeadIds) {
      if (input.autoEnrichContacts) {
        try {
          const enrichRes = await this.enrichLeadFromWebsite(leadId);
          if (enrichRes.extracted) {
            if (enrichRes.extracted.bestEmail) emailsExtractedCount++;
            if (enrichRes.extracted.whatsappNumbers.length > 0) {
              whatsappExtractedCount++;
            }
            enrichSummaryByLead[leadId] = {
              emailsFound: enrichRes.extracted.emails,
              whatsappLinks: enrichRes.extracted.whatsappLinks,
              socialLinks: enrichRes.extracted.socialLinks,
            };
          }
        } catch (err) {
          logger.warn({ leadId, err }, "Website contact enrichment skipped");
        }
      }

      if (input.autoResearch && isGeminiConfigured()) {
        try {
          await this.researchService.researchLead(leadId);
          researchedCount++;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          researchErrors.push({ leadId, message });
        }
      }
    }

    const freshLeads = await prisma.lead.findMany({
      where: { id: { in: discovery.insertedLeadIds } },
      orderBy: { createdAt: "desc" },
    });

    const leads = freshLeads.map((row) => ({
      ...mapLead(row),
      discoveredExtras: enrichSummaryByLead[row.id] ?? null,
    }));

    return {
      campaignId: campaign.id,
      campaignName: campaign.name,
      discovery,
      enrichment: {
        emailsExtractedCount,
        whatsappExtractedCount,
        researchedCount,
        geminiConfigured: isGeminiConfigured(),
        researchErrors,
      },
      leads,
    };
  }
}
