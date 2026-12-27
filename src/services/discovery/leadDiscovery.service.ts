import { Prisma } from "@prisma/client";
import { prisma } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { asStringArray } from "../../db/mappers";
import type { ChannelType, DiscoverySource } from "../../types/domain";
import {
  checkDndStatus,
  evaluateComplianceRequirements,
} from "../../utils/compliance";
import { detectGeoLocale } from "../../utils/geoLocale";
import {
  buildLeadDedupeHash,
  generateUnsubscribeToken,
  isCorporateDomain,
  normalizeDomain,
  normalizeEmail,
  normalizePhoneE164,
  normalizeWebsiteUrl,
} from "../../utils/normalize";
import { ApolloClient } from "./apollo.client";
import type { DiscoveryRunResult, RawDiscoveredLead } from "./discovery.types";
import { GooglePlacesClient } from "./googlePlaces.client";

export class LeadDiscoveryService {
  private readonly apolloClient: ApolloClient;
  private readonly googlePlacesClient: GooglePlacesClient;

  constructor(
    apolloClient: ApolloClient = new ApolloClient(),
    googlePlacesClient: GooglePlacesClient = new GooglePlacesClient()
  ) {
    this.apolloClient = apolloClient;
    this.googlePlacesClient = googlePlacesClient;
  }

  public async discoverForCampaign(
    campaignId: string,
    overrideMaxLeads?: number
  ): Promise<DiscoveryRunResult> {
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
    });
    if (!campaign) {
      throw new Error(`Campaign not found: ${campaignId}`);
    }

    const maxLeads = Math.min(
      overrideMaxLeads ?? campaign.maxLeads ?? 100,
      env.DISCOVERY_MAX_PER_CAMPAIGN
    );

    const configuredSources = asStringArray(
      campaign.discoverySources
    ) as DiscoverySource[];
    const sources: DiscoverySource[] =
      configuredSources.length > 0
        ? configuredSources
        : ["APOLLO", "GOOGLE_PLACES"];

    const targetCountries = asStringArray(campaign.targetCountries);
    const targetCities = asStringArray(campaign.targetCities);
    const targetIndustries = asStringArray(campaign.targetIndustries);
    const targetCompanySizes = asStringArray(campaign.targetCompanySizes);
    const targetKeywords = asStringArray(campaign.targetKeywords);
    const targetJobTitles = asStringArray(campaign.targetJobTitles);
    const outreachChannels = asStringArray(
      campaign.outreachChannels
    ) as ChannelType[];

    const queryParams = {
      countries: targetCountries,
      cities: targetCities,
      industries: targetIndustries,
      companySizes: targetCompanySizes,
      keywords: targetKeywords,
      jobTitles: targetJobTitles,
      maxLeads,
      apolloFilters: campaign.apolloFilters as Record<string, unknown> | undefined,
    };

    const sourceBreakdown: Record<DiscoverySource, number> = {
      APOLLO: 0,
      GOOGLE_PLACES: 0,
      MANUAL: 0,
    };
    const errors: Array<{ source: DiscoverySource; message: string }> = [];
    const rawLeads: RawDiscoveredLead[] = [];

    const providerTasks: Array<Promise<void>> = [];

    if (sources.includes("APOLLO")) {
      providerTasks.push(
        this.apolloClient
          .searchDecisionMakers(queryParams)
          .then((items) => {
            sourceBreakdown.APOLLO = items.length;
            rawLeads.push(...items);
          })
          .catch((err) => {
            const message = err instanceof Error ? err.message : String(err);
            logger.error({ campaignId, err }, "Apollo discovery provider error");
            errors.push({ source: "APOLLO", message });
          })
      );
    }

    if (sources.includes("GOOGLE_PLACES")) {
      providerTasks.push(
        this.googlePlacesClient
          .searchBusinesses(queryParams)
          .then((items) => {
            sourceBreakdown.GOOGLE_PLACES = items.length;
            rawLeads.push(...items);
          })
          .catch((err) => {
            const message = err instanceof Error ? err.message : String(err);
            logger.error({ campaignId, err }, "Google Places discovery provider error");
            errors.push({ source: "GOOGLE_PLACES", message });
          })
      );
    }

    await Promise.all(providerTasks);

    const result: DiscoveryRunResult = {
      campaignId,
      totalFetched: rawLeads.length,
      insertedCount: 0,
      deduplicatedSkipped: 0,
      dndSkipped: 0,
      invalidSkipped: 0,
      sourceBreakdown,
      errors,
      insertedLeadIds: [],
    };

    const seenHashes = new Set<string>();
    const seenEmails = new Set<string>();
    const seenPhones = new Set<string>();
    const seenDomains = new Set<string>();

    for (const raw of rawLeads) {
      if (result.insertedCount >= maxLeads) break;

      const companyName = raw.companyName?.trim();
      if (!companyName) {
        result.invalidSkipped++;
        continue;
      }

      const email = normalizeEmail(raw.email);
      const website = normalizeWebsiteUrl(raw.website);
      const normalizedDomain =
        normalizeDomain(website) ??
        (email ? normalizeDomain(email.split("@")[1]) : undefined);

      const prelimGeo = detectGeoLocale({
        country: raw.country ?? targetCountries[0],
        city: raw.city,
        state: raw.state,
        hintIndustry: raw.industry ?? targetIndustries[0],
      });

      const phoneParsed = normalizePhoneE164(
        raw.phoneRaw,
        prelimGeo.countryCode || undefined
      );
      const phoneE164 = phoneParsed.e164;

      if (!email && !phoneE164 && !website) {
        result.invalidSkipped++;
        continue;
      }

      const geo = detectGeoLocale({
        country: raw.country ?? targetCountries[0],
        city: raw.city,
        state: raw.state,
        phoneE164,
        hintIndustry: raw.industry ?? targetIndustries[0],
      });

      const dedupeHash = buildLeadDedupeHash({
        email,
        phoneE164,
        normalizedDomain,
        googlePlaceId: raw.googlePlaceId,
        apolloId: raw.apolloId,
        companyName,
        city: raw.city,
        countryCode: geo.countryCode,
      });

      if (
        seenHashes.has(dedupeHash) ||
        (email && seenEmails.has(email)) ||
        (phoneE164 && seenPhones.has(phoneE164)) ||
        (normalizedDomain &&
          isCorporateDomain(normalizedDomain) &&
          seenDomains.has(normalizedDomain))
      ) {
        result.deduplicatedSkipped++;
        continue;
      }

      const dnd = await checkDndStatus({
        email,
        phoneE164,
        domain: isCorporateDomain(normalizedDomain) ? normalizedDomain : undefined,
      });
      if (dnd.blocked) {
        result.dndSkipped++;
        continue;
      }

      // Cross-campaign MySQL deduplication check
      const duplicateConditions: Prisma.LeadWhereInput[] = [{ dedupeHash }];
      if (email) duplicateConditions.push({ contactEmail: email });
      if (phoneE164) duplicateConditions.push({ contactPhoneE164: phoneE164 });
      if (raw.googlePlaceId) {
        duplicateConditions.push({ googlePlaceId: raw.googlePlaceId });
      }
      if (raw.apolloId) {
        duplicateConditions.push({ apolloId: raw.apolloId });
      }
      if (normalizedDomain && isCorporateDomain(normalizedDomain)) {
        duplicateConditions.push({ normalizedDomain });
      }

      const existing = await prisma.lead.findFirst({
        where: { OR: duplicateConditions },
        select: { id: true },
      });
      if (existing) {
        result.deduplicatedSkipped++;
        continue;
      }

      const complianceReqs = evaluateComplianceRequirements(geo.complianceRegime);
      const activeChannels = outreachChannels.filter((ch) =>
        ch === "EMAIL"
          ? Boolean(email)
          : Boolean(phoneE164 && phoneParsed.isMobileCandidate)
      );

      try {
        const created = await prisma.lead.create({
          data: {
            campaignId: campaign.id,
            source: raw.source,
            apolloId: raw.apolloId || null,
            apolloOrganizationId: raw.apolloOrganizationId || null,
            googlePlaceId: raw.googlePlaceId || null,
            dedupeHash,
            companyName: companyName.slice(0, 240),
            website: website?.slice(0, 500) ?? null,
            normalizedDomain: normalizedDomain?.slice(0, 191) ?? null,
            industry: (raw.industry ?? targetIndustries[0])?.slice(0, 160) ?? null,
            companySize: raw.companySize?.slice(0, 32) ?? null,
            employeeCount: raw.employeeCount ?? null,
            description: raw.description ?? null,
            rating: raw.rating ?? null,
            reviewCount: raw.reviewCount ?? null,

            contactFirstName: raw.firstName?.slice(0, 120) ?? null,
            contactLastName: raw.lastName?.slice(0, 120) ?? null,
            contactFullName: raw.fullName?.slice(0, 200) ?? null,
            contactTitle: raw.title?.slice(0, 160) ?? null,
            contactEmail: email?.slice(0, 191) ?? null,
            contactEmailVerified: Boolean(raw.emailVerified),
            contactEmailStatus: raw.emailStatus?.slice(0, 64) ?? null,
            contactPhoneRaw: raw.phoneRaw?.slice(0, 64) ?? null,
            contactPhoneE164: phoneE164?.slice(0, 32) ?? null,
            contactWhatsapp:
              phoneE164 && phoneParsed.isMobileCandidate
                ? phoneE164.slice(0, 32)
                : null,
            contactLinkedinUrl: raw.linkedinUrl?.slice(0, 500) ?? null,

            country: geo.country?.slice(0, 100) ?? null,
            countryCode: geo.countryCode ? geo.countryCode.slice(0, 2) : null,
            state: raw.state?.slice(0, 100) ?? null,
            city: raw.city?.slice(0, 120) ?? null,
            address: raw.address?.slice(0, 500) ?? null,
            timezone: geo.timezone,
            language: geo.language,
            culturalTone: geo.culturalTone?.slice(0, 500) ?? null,
            localeConfidence: geo.localeConfidence,

            researchTechStackHints: [],
            researchTechGaps: [],
            researchPainPoints: [],
            researchPersonalizationHooks: [],
            researchMatchedOffer: campaign.preferredOffer ?? null,

            status: "NEW",
            activeChannels,
            sequenceStep: 0,

            complianceRegime: complianceReqs.regime,
            complianceRequiresOptOutLine: complianceReqs.requiresExplicitOptOutLine,
            complianceRequiresAddressFooter:
              complianceReqs.requiresPhysicalAddressFooter,
            complianceGdprLegitInterest:
              complianceReqs.gdprLegitimateInterestBasis,
            complianceWhatsappOptIn: "UNKNOWN",
            complianceDndCheckedAt: new Date(),
            unsubscribeToken: generateUnsubscribeToken(),
            rawEnrichment: (raw.raw ?? undefined) as
              | Prisma.InputJsonValue
              | undefined,
          },
          select: { id: true },
        });

        seenHashes.add(dedupeHash);
        if (email) seenEmails.add(email);
        if (phoneE164) seenPhones.add(phoneE164);
        if (normalizedDomain && isCorporateDomain(normalizedDomain)) {
          seenDomains.add(normalizedDomain);
        }

        result.insertedCount++;
        result.insertedLeadIds.push(created.id);
      } catch (err) {
        // Prisma unique constraint violation (MySQL duplicate key race condition)
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002"
        ) {
          result.deduplicatedSkipped++;
          continue;
        }
        throw err;
      }
    }

    await prisma.campaign.update({
      where: { id: campaign.id },
      data: {
        lastDiscoveryAt: new Date(),
        metricsDiscovered: { increment: result.insertedCount },
        metricsDeduplicatedSkipped: { increment: result.deduplicatedSkipped },
        metricsDndSkipped: { increment: result.dndSkipped },
      },
    });

    logger.info(
      {
        campaignId,
        totalFetched: result.totalFetched,
        inserted: result.insertedCount,
        deduplicatedSkipped: result.deduplicatedSkipped,
        dndSkipped: result.dndSkipped,
      },
      "Campaign lead discovery run finished (MySQL)"
    );

    return result;
  }
}
