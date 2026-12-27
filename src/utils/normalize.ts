import crypto from "crypto";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "rediffmail.com",
  "zoho.com",
]);

export function normalizeEmail(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(cleaned) ? cleaned : undefined;
}

export function normalizeDomain(rawUrlOrDomain?: string | null): string | undefined {
  if (!rawUrlOrDomain) return undefined;
  let candidate = rawUrlOrDomain.trim().toLowerCase();
  if (!candidate) return undefined;

  if (!/^https?:\/\//.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    let host = parsed.hostname.toLowerCase();
    if (host.startsWith("www.")) {
      host = host.slice(4);
    }
    if (!host || !host.includes(".")) return undefined;
    return host;
  } catch {
    return undefined;
  }
}

export function isCorporateDomain(domain?: string): boolean {
  if (!domain) return false;
  return !FREE_EMAIL_DOMAINS.has(domain.toLowerCase());
}

export function normalizeWebsiteUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let candidate = raw.trim();
  if (!candidate) return undefined;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function normalizePhoneE164(
  rawPhone?: string | null,
  defaultCountryCode?: string
): { e164?: string; isMobileCandidate: boolean } {
  if (!rawPhone) return { isMobileCandidate: false };
  const cleaned = rawPhone.trim();
  if (!cleaned) return { isMobileCandidate: false };

  const cc =
    defaultCountryCode && /^[A-Z]{2}$/i.test(defaultCountryCode)
      ? (defaultCountryCode.toUpperCase() as CountryCode)
      : undefined;

  const parsed = parsePhoneNumberFromString(cleaned, cc);
  if (parsed && parsed.isValid()) {
    const type = parsed.getType();
    const isMobileCandidate =
      type === "MOBILE" || type === "FIXED_LINE_OR_MOBILE" || type === undefined;
    return { e164: parsed.number, isMobileCandidate };
  }

  // Fallback for international digits starting with '+'
  const digitsOnly = cleaned.replace(/[^\d+]/g, "");
  if (/^\+[1-9]\d{7,14}$/.test(digitsOnly)) {
    return { e164: digitsOnly, isMobileCandidate: true };
  }

  return { isMobileCandidate: false };
}

export function normalizeCompanyName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b(pvt|private|ltd|limited|llc|inc|incorporated|corp|corporation|llp|gmbh|plc)\b\.?/gi, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Generates a stable SHA-256 deduplication fingerprint for a lead so the same
 * business/contact is never inserted twice across campaigns or discovery sources.
 */
export function buildLeadDedupeHash(input: {
  email?: string;
  phoneE164?: string;
  normalizedDomain?: string;
  googlePlaceId?: string;
  apolloId?: string;
  companyName: string;
  city?: string;
  countryCode?: string;
}): string {
  const canonical =
    (input.email && `email:${input.email}`) ||
    (input.apolloId && `apollo:${input.apolloId}`) ||
    (input.googlePlaceId && `gplace:${input.googlePlaceId}`) ||
    (input.normalizedDomain && isCorporateDomain(input.normalizedDomain)
      ? `domain:${input.normalizedDomain}`
      : undefined) ||
    (input.phoneE164 && `phone:${input.phoneE164}`) ||
    `name:${normalizeCompanyName(input.companyName)}|${(input.city ?? "").toLowerCase()}|${(input.countryCode ?? "").toLowerCase()}`;

  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function generateUnsubscribeToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}
