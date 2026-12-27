import type { DiscoverySource } from "../../types/domain";

export interface RawDiscoveredLead {
  source: DiscoverySource;
  apolloId?: string;
  apolloOrganizationId?: string;
  googlePlaceId?: string;

  companyName: string;
  website?: string;
  industry?: string;
  companySize?: string;
  employeeCount?: number;
  description?: string;
  rating?: number;
  reviewCount?: number;

  firstName?: string;
  lastName?: string;
  fullName?: string;
  title?: string;
  email?: string;
  emailVerified?: boolean;
  emailStatus?: string;
  phoneRaw?: string;
  linkedinUrl?: string;

  country?: string;
  state?: string;
  city?: string;
  address?: string;

  raw?: Record<string, unknown>;
}

export interface DiscoveryQueryParams {
  countries: string[];
  cities: string[];
  industries: string[];
  companySizes: string[];
  keywords: string[];
  jobTitles: string[];
  maxLeads: number;
  apolloFilters?: Record<string, unknown>;
}

export interface DiscoveryRunResult {
  campaignId: string;
  totalFetched: number;
  insertedCount: number;
  deduplicatedSkipped: number;
  dndSkipped: number;
  invalidSkipped: number;
  sourceBreakdown: Record<DiscoverySource, number>;
  errors: Array<{ source: DiscoverySource; message: string }>;
  insertedLeadIds: string[];
}
