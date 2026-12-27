import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { fetchWithRetry } from "../../utils/http";
import type { DiscoveryQueryParams, RawDiscoveredLead } from "./discovery.types";

interface GooglePlaceAddressComponent {
  longText?: string;
  shortText?: string;
  types?: string[];
}

interface GooglePlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  internationalPhoneNumber?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  primaryTypeDisplayName?: { text?: string };
  rating?: number;
  userRatingCount?: number;
  addressComponents?: GooglePlaceAddressComponent[];
}

interface GooglePlacesSearchResponse {
  places?: GooglePlace[];
  nextPageToken?: string;
}

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.internationalPhoneNumber",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.primaryTypeDisplayName",
  "places.rating",
  "places.userRatingCount",
  "places.addressComponents",
  "nextPageToken",
].join(",");

function extractAddressComponent(
  components: GooglePlaceAddressComponent[] | undefined,
  type: string
): string | undefined {
  return components?.find((c) => c.types?.includes(type))?.longText;
}

/**
 * Client for Google Places API (New v1 `places:searchText`) ideal for discovering
 * clinics, hospitals, coaching institutes, dental centers, and local SMBs worldwide.
 */
export class GooglePlacesClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(
    apiKey: string = env.GOOGLE_PLACES_API_KEY,
    baseUrl: string = env.GOOGLE_PLACES_BASE_URL
  ) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async searchBusinesses(
    params: DiscoveryQueryParams
  ): Promise<RawDiscoveredLead[]> {
    if (!this.isConfigured()) {
      logger.warn(
        "Google Places API key not configured; skipping Google Places discovery"
      );
      return [];
    }

    const queries = this.buildSearchQueries(params);
    const results: RawDiscoveredLead[] = [];

    for (const { textQuery, industry, city, country } of queries) {
      if (results.length >= params.maxLeads) break;

      let pageToken: string | undefined;
      for (let page = 0; page < 2; page++) {
        if (results.length >= params.maxLeads) break;

        const payload: Record<string, unknown> = {
          textQuery,
          pageSize: Math.min(20, params.maxLeads - results.length),
          languageCode: "en",
        };
        if (pageToken) {
          payload.pageToken = pageToken;
        }

        const url = `${this.baseUrl}/places:searchText`;
        const response = await fetchWithRetry(url, {
          method: "POST",
          timeoutMs: env.DISCOVERY_HTTP_TIMEOUT_MS,
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": this.apiKey,
            "X-Goog-FieldMask": FIELD_MASK,
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(
            `Google Places search failed (${response.status}): ${errText.slice(0, 300)}`
          );
        }

        const data = (await response.json()) as GooglePlacesSearchResponse;
        const places = data.places ?? [];
        if (places.length === 0) break;

        for (const place of places) {
          if (results.length >= params.maxLeads) break;
          const companyName = place.displayName?.text?.trim();
          if (!companyName) continue;

          const resolvedCountry =
            extractAddressComponent(place.addressComponents, "country") ?? country;
          const resolvedCity =
            extractAddressComponent(place.addressComponents, "locality") ??
            extractAddressComponent(
              place.addressComponents,
              "administrative_area_level_2"
            ) ??
            city;
          const resolvedState = extractAddressComponent(
            place.addressComponents,
            "administrative_area_level_1"
          );

          results.push({
            source: "GOOGLE_PLACES",
            googlePlaceId: place.id,
            companyName,
            website: place.websiteUri,
            industry: place.primaryTypeDisplayName?.text ?? industry,
            rating: place.rating,
            reviewCount: place.userRatingCount,
            phoneRaw: place.internationalPhoneNumber ?? place.nationalPhoneNumber,
            country: resolvedCountry,
            state: resolvedState,
            city: resolvedCity,
            address: place.formattedAddress,
            raw: {
              textQuery,
              googlePlaceId: place.id,
              rating: place.rating,
              reviewCount: place.userRatingCount,
            },
          });
        }

        pageToken = data.nextPageToken;
        if (!pageToken) break;
      }
    }

    logger.info({ fetched: results.length }, "Google Places lead discovery completed");
    return results;
  }

  private buildSearchQueries(
    params: DiscoveryQueryParams
  ): Array<{ textQuery: string; industry?: string; city?: string; country?: string }> {
    const industries = params.industries.length > 0 ? params.industries : params.keywords;
    const targetIndustries = industries.length > 0 ? industries : ["business"];
    const targetLocations =
      params.cities.length > 0
        ? params.cities.map((city) => ({ city, country: params.countries[0] }))
        : params.countries.length > 0
          ? params.countries.map((country) => ({ city: undefined, country }))
          : [{ city: undefined, country: undefined }];

    const queries: Array<{
      textQuery: string;
      industry?: string;
      city?: string;
      country?: string;
    }> = [];

    for (const industry of targetIndustries) {
      for (const loc of targetLocations) {
        const locationText = [loc.city, loc.country].filter(Boolean).join(", ");
        const textQuery = locationText ? `${industry} in ${locationText}` : industry;
        queries.push({
          textQuery,
          industry,
          city: loc.city,
          country: loc.country,
        });
      }
    }

    // Limit total fan-out queries to keep API costs bounded
    return queries.slice(0, 12);
  }
}
