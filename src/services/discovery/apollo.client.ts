import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { fetchWithRetry } from "../../utils/http";
import type { DiscoveryQueryParams, RawDiscoveredLead } from "./discovery.types";

interface ApolloPerson {
  id?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  title?: string;
  email?: string;
  email_status?: string;
  linkedin_url?: string;
  city?: string;
  state?: string;
  country?: string;
  phone_numbers?: Array<{ raw_number?: string; sanitized_number?: string; type?: string }>;
  organization_id?: string;
  organization?: {
    id?: string;
    name?: string;
    website_url?: string;
    primary_domain?: string;
    industry?: string;
    estimated_num_employees?: number;
    short_description?: string;
    city?: string;
    state?: string;
    country?: string;
    primary_phone?: { number?: string; sanitized_number?: string };
  };
}

interface ApolloSearchResponse {
  people?: ApolloPerson[];
  pagination?: {
    page?: number;
    per_page?: number;
    total_entries?: number;
    total_pages?: number;
  };
}

/**
 * Maps human-readable company size ranges (e.g., "11-50") to Apollo's expected "11,50" format.
 */
function formatApolloEmployeeRanges(sizes: string[]): string[] {
  return sizes
    .map((s) => s.trim().replace(/\s+/g, ""))
    .map((s) => {
      if (s.endsWith("+")) return `${s.slice(0, -1)},100000`;
      if (s.includes("-")) return s.replace("-", ",");
      return s;
    })
    .filter(Boolean);
}

export class ApolloClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(apiKey: string = env.APOLLO_API_KEY, baseUrl: string = env.APOLLO_BASE_URL) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async searchDecisionMakers(
    params: DiscoveryQueryParams
  ): Promise<RawDiscoveredLead[]> {
    if (!this.isConfigured()) {
      logger.warn("Apollo API key not configured; skipping Apollo lead discovery");
      return [];
    }

    const results: RawDiscoveredLead[] = [];
    const perPage = Math.min(25, params.maxLeads);
    const maxPages = Math.min(4, Math.ceil(params.maxLeads / perPage));

    const locations = [
      ...params.cities,
      ...params.countries,
    ].filter(Boolean);

    const keywordTags = [
      ...params.industries,
      ...params.keywords,
    ].filter(Boolean);

    for (let page = 1; page <= maxPages; page++) {
      if (results.length >= params.maxLeads) break;

      const body: Record<string, unknown> = {
        page,
        per_page: perPage,
        person_titles: params.jobTitles.length > 0 ? params.jobTitles : undefined,
        person_locations: locations.length > 0 ? locations : undefined,
        q_organization_keyword_tags: keywordTags.length > 0 ? keywordTags : undefined,
        organization_num_employees_ranges:
          params.companySizes.length > 0
            ? formatApolloEmployeeRanges(params.companySizes)
            : undefined,
        contact_email_status: ["verified", "likely to engage"],
        ...params.apolloFilters,
      };

      const url = `${this.baseUrl}/mixed_people/search`;
      const response = await fetchWithRetry(url, {
        method: "POST",
        timeoutMs: env.DISCOVERY_HTTP_TIMEOUT_MS,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-cache",
          "X-Api-Key": this.apiKey,
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        throw new Error(
          `Apollo search failed (${response.status}): ${errText.slice(0, 300)}`
        );
      }

      const data = (await response.json()) as ApolloSearchResponse;
      const people = data.people ?? [];
      if (people.length === 0) break;

      for (const person of people) {
        if (results.length >= params.maxLeads) break;

        const org = person.organization;
        const companyName = org?.name?.trim();
        if (!companyName) continue;

        const bestPhone =
          person.phone_numbers?.find((p) => p.type === "mobile")?.sanitized_number ??
          person.phone_numbers?.[0]?.sanitized_number ??
          person.phone_numbers?.[0]?.raw_number ??
          org?.primary_phone?.sanitized_number ??
          org?.primary_phone?.number;

        const employeeCount = org?.estimated_num_employees;

        results.push({
          source: "APOLLO",
          apolloId: person.id,
          apolloOrganizationId: person.organization_id ?? org?.id,
          companyName,
          website: org?.website_url ?? org?.primary_domain,
          industry: org?.industry ?? params.industries[0],
          employeeCount,
          companySize: inferCompanySizeBucket(employeeCount),
          description: org?.short_description,
          firstName: person.first_name,
          lastName: person.last_name,
          fullName:
            person.name ??
            [person.first_name, person.last_name].filter(Boolean).join(" ").trim(),
          title: person.title,
          email:
            person.email && !person.email.includes("email_not_unlocked")
              ? person.email
              : undefined,
          emailVerified: person.email_status === "verified",
          emailStatus: person.email_status,
          phoneRaw: bestPhone,
          linkedinUrl: person.linkedin_url,
          country: person.country ?? org?.country,
          state: person.state ?? org?.state,
          city: person.city ?? org?.city,
          raw: {
            apolloPersonId: person.id,
            emailStatus: person.email_status,
            orgDomain: org?.primary_domain,
          },
        });
      }

      const totalPages = data.pagination?.total_pages ?? page;
      if (page >= totalPages) break;
    }

    logger.info({ fetched: results.length }, "Apollo lead discovery completed");
    return results;
  }

  /**
   * Optional single-person email/phone enrichment endpoint for high-value leads.
   */
  public async enrichPersonById(apolloId: string): Promise<Partial<RawDiscoveredLead> | null> {
    if (!this.isConfigured()) return null;

    const url = `${this.baseUrl}/people/match`;
    const response = await fetchWithRetry(url, {
      method: "POST",
      timeoutMs: env.DISCOVERY_HTTP_TIMEOUT_MS,
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": this.apiKey,
      },
      body: JSON.stringify({
        id: apolloId,
        reveal_personal_emails: false,
      }),
    });

    if (!response.ok) {
      logger.warn({ apolloId, status: response.status }, "Apollo enrichment failed");
      return null;
    }

    const data = (await response.json()) as { person?: ApolloPerson };
    const person = data.person;
    if (!person) return null;

    return {
      email:
        person.email && !person.email.includes("email_not_unlocked")
          ? person.email
          : undefined,
      emailVerified: person.email_status === "verified",
      emailStatus: person.email_status,
      phoneRaw: person.phone_numbers?.[0]?.sanitized_number,
      linkedinUrl: person.linkedin_url,
    };
  }
}

function inferCompanySizeBucket(employees?: number): string | undefined {
  if (!employees || employees <= 0) return undefined;
  if (employees <= 10) return "1-10";
  if (employees <= 50) return "11-50";
  if (employees <= 200) return "51-200";
  if (employees <= 500) return "201-500";
  if (employees <= 1000) return "501-1000";
  return "1001+";
}
