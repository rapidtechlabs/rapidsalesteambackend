import * as cheerio from "cheerio";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { fetchWithRetry } from "../../utils/http";
import {
  normalizeEmail,
  normalizePhoneE164,
  normalizeWebsiteUrl,
} from "../../utils/normalize";

export interface ExtractedContactInfo {
  website: string;
  pagesScanned: string[];
  emails: string[];
  bestEmail?: string;
  whatsappLinks: string[];
  whatsappNumbers: string[];
  phones: string[];
  socialLinks: {
    linkedin?: string;
    instagram?: string;
    facebook?: string;
    twitter?: string;
    youtube?: string;
  };
  pageTitle?: string;
  metaDescription?: string;
}

const JUNK_EMAIL_SUBSTRINGS = [
  "noreply@",
  "no-reply@",
  "donotreply@",
  "do-not-reply@",
  "example.com",
  "example.org",
  "sentry.io",
  "wixpress.com",
  "cloudflare.com",
  "schema.org",
  "w3.org",
  "domain.com",
  "yourdomain.com",
  "email.com",
  "test@",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".svg",
  ".gif",
  ".css",
  ".js",
];

const EMAIL_PRIORITY_PREFIXES = [
  "founder@",
  "ceo@",
  "director@",
  "owner@",
  "dr.",
  "info@",
  "contact@",
  "hello@",
  "sales@",
  "enquir",
  "inquir",
  "admin@",
  "appointment",
  "booking",
  "admission",
  "office@",
  "support@",
];

function isSafePublicUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  return !(
    host === "localhost" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  );
}

function isUsefulEmail(email: string): boolean {
  const lower = email.toLowerCase();
  if (lower.length > 120 || lower.length < 6) return false;
  if (JUNK_EMAIL_SUBSTRINGS.some((junk) => lower.includes(junk))) return false;
  const domain = lower.split("@")[1] ?? "";
  if (!domain.includes(".") || /\d{6,}/.test(domain)) return false;
  return true;
}

function rankEmail(email: string, companyDomain?: string): number {
  const lower = email.toLowerCase();
  let score = 0;
  if (companyDomain && lower.endsWith(`@${companyDomain.toLowerCase()}`)) {
    score += 50;
  }
  const idx = EMAIL_PRIORITY_PREFIXES.findIndex((p) => lower.startsWith(p));
  if (idx !== -1) {
    score += Math.max(5, 30 - idx);
  }
  return score;
}

function extractSocialFromUrl(
  href: string,
  socials: ExtractedContactInfo["socialLinks"]
): void {
  const clean = href.trim();
  if (!/^https?:\/\//i.test(clean)) return;
  const lower = clean.toLowerCase();

  if (
    !socials.linkedin &&
    (lower.includes("linkedin.com/company/") || lower.includes("linkedin.com/in/"))
  ) {
    socials.linkedin = clean.split("?")[0];
  } else if (
    !socials.instagram &&
    lower.includes("instagram.com/") &&
    !lower.includes("instagram.com/p/") &&
    !lower.includes("instagram.com/reel/")
  ) {
    socials.instagram = clean.split("?")[0];
  } else if (
    !socials.facebook &&
    lower.includes("facebook.com/") &&
    !lower.includes("sharer") &&
    !lower.includes("tr?")
  ) {
    socials.facebook = clean.split("?")[0];
  } else if (
    !socials.twitter &&
    (lower.includes("twitter.com/") || lower.includes("x.com/")) &&
    !lower.includes("intent/")
  ) {
    socials.twitter = clean.split("?")[0];
  } else if (
    !socials.youtube &&
    (lower.includes("youtube.com/@") ||
      lower.includes("youtube.com/channel/") ||
      lower.includes("youtube.com/c/"))
  ) {
    socials.youtube = clean.split("?")[0];
  }
}

/**
 * Extracts verified public contact info (business emails, WhatsApp links/numbers,
 * phones, and social profiles) from a prospect's public website — homepage plus
 * discovered /contact and /about pages — at zero API cost using Cheerio.
 */
export async function extractContactsFromWebsite(
  rawUrl: string,
  defaultCountryCode?: string
): Promise<ExtractedContactInfo | null> {
  const normalized = normalizeWebsiteUrl(rawUrl);
  if (!normalized || !isSafePublicUrl(normalized)) {
    return null;
  }

  const origin = new URL(normalized).origin;
  const companyDomain = new URL(normalized).hostname.replace(/^www\./, "");

  const emailSet = new Set<string>();
  const whatsappLinks = new Set<string>();
  const whatsappNumbers = new Set<string>();
  const phoneSet = new Set<string>();
  const socialLinks: ExtractedContactInfo["socialLinks"] = {};
  const pagesScanned: string[] = [];

  let pageTitle: string | undefined;
  let metaDescription: string | undefined;

  const candidateSubpaths = new Set<string>();

  const fetchAndParse = async (pageUrl: string, isHome: boolean): Promise<void> => {
    if (!isSafePublicUrl(pageUrl)) return;
    try {
      const res = await fetchWithRetry(pageUrl, {
        method: "GET",
        timeoutMs: Math.min(env.SCRAPE_TIMEOUT_MS, 10_000),
        retries: 1,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; RapidTechContactFinder/1.0; +https://rapidtechlabs.in)",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      if (!res.ok) return;
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("text/html")) return;

      const html = await res.text();
      pagesScanned.push(pageUrl);

      const $ = cheerio.load(html);
      if (isHome) {
        pageTitle = $("title").first().text().trim() || undefined;
        metaDescription =
          $('meta[name="description"]').attr("content")?.trim() || undefined;
      }

      // Scan anchor links for mailto:, tel:, wa.me, social profiles, and contact/about pages
      $("a[href]").each((_i, el) => {
        const href = ($(el).attr("href") ?? "").trim();
        if (!href) return;

        if (/^mailto:/i.test(href)) {
          const rawMail = href.replace(/^mailto:/i, "").split("?")[0] ?? "";
          const norm = normalizeEmail(decodeURIComponent(rawMail));
          if (norm && isUsefulEmail(norm)) emailSet.add(norm);
          return;
        }

        if (/^tel:/i.test(href)) {
          const rawPhone = href.replace(/^tel:/i, "").split("?")[0] ?? "";
          const parsed = normalizePhoneE164(rawPhone, defaultCountryCode);
          if (parsed.e164) phoneSet.add(parsed.e164);
          return;
        }

        if (/wa\.me\/|api\.whatsapp\.com\/send/i.test(href)) {
          whatsappLinks.add(href);
          const waMatch =
            href.match(/wa\.me\/(\+?\d{8,15})/i) ??
            href.match(/phone=(\+?\d{8,15})/i);
          if (waMatch?.[1]) {
            const digits = waMatch[1].startsWith("+")
              ? waMatch[1]
              : `+${waMatch[1]}`;
            const parsed = normalizePhoneE164(digits, defaultCountryCode);
            if (parsed.e164) whatsappNumbers.add(parsed.e164);
          }
          return;
        }

        extractSocialFromUrl(href, socialLinks);

        if (isHome) {
          try {
            const abs = new URL(href, origin);
            if (
              abs.origin === origin &&
              /\/(contact|contact-us|contactus|about|about-us|reach-us|get-in-touch)\b/i.test(
                abs.pathname
              )
            ) {
              candidateSubpaths.add(abs.toString().split("#")[0] ?? abs.toString());
            }
          } catch {
            // ignore malformed relative link
          }
        }
      });

      // Extract visible text emails via regex
      $("script, style, noscript").remove();
      const bodyText = $("body").text();
      const emailMatches =
        bodyText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [];
      for (const candidate of emailMatches) {
        const norm = normalizeEmail(candidate);
        if (norm && isUsefulEmail(norm)) emailSet.add(norm);
      }

      // Check inline raw HTML for wa.me links inside JS buttons/widgets
      const rawWaMatches =
        html.match(/https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send)[^"'\s<>)]+/gi) ??
        [];
      for (const waUrl of rawWaMatches) {
        whatsappLinks.add(waUrl);
        const m =
          waUrl.match(/wa\.me\/(\+?\d{8,15})/i) ??
          waUrl.match(/phone=(\+?\d{8,15})/i);
        if (m?.[1]) {
          const digits = m[1].startsWith("+") ? m[1] : `+${m[1]}`;
          const parsed = normalizePhoneE164(digits, defaultCountryCode);
          if (parsed.e164) whatsappNumbers.add(parsed.e164);
        }
      }
    } catch (err) {
      logger.debug({ pageUrl, err }, "Contact extraction fetch failed");
    }
  };

  await fetchAndParse(normalized, true);

  // Add common contact paths if homepage didn't expose links explicitly
  if (emailSet.size === 0 && candidateSubpaths.size === 0) {
    candidateSubpaths.add(`${origin}/contact`);
    candidateSubpaths.add(`${origin}/contact-us`);
    candidateSubpaths.add(`${origin}/about`);
  }

  // Scan up to 3 discovered contact/about subpages
  const subpages = [...candidateSubpaths].slice(0, 3);
  for (const sub of subpages) {
    if (sub === normalized) continue;
    await fetchAndParse(sub, false);
  }

  const emails = [...emailSet].sort(
    (a, b) => rankEmail(b, companyDomain) - rankEmail(a, companyDomain)
  );

  return {
    website: normalized,
    pagesScanned,
    emails,
    bestEmail: emails[0],
    whatsappLinks: [...whatsappLinks].slice(0, 5),
    whatsappNumbers: [...whatsappNumbers].slice(0, 5),
    phones: [...phoneSet].slice(0, 5),
    socialLinks,
    pageTitle,
    metaDescription,
  };
}
