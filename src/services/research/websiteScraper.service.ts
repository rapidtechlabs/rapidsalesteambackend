import * as cheerio from "cheerio";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { fetchWithRetry } from "../../utils/http";

export interface ScrapedSiteResult {
  url: string;
  scraperUsed: "JINA" | "CHEERIO";
  title?: string;
  metaDescription?: string;
  textSnippet: string;
  techStackHints: string[];
  signals: {
    hasHttps: boolean;
    hasWhatsAppWidget: boolean;
    hasChatWidget: boolean;
    hasBookingSignal: boolean;
  };
}

const MAX_SNIPPET_LENGTH = 5500;

/**
 * Basic SSRF protection: ensures only public HTTP(S) destinations are scraped.
 */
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
  if (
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
  ) {
    return false;
  }

  return true;
}

function detectTechHints(contentLower: string): {
  hints: string[];
  hasWhatsAppWidget: boolean;
  hasChatWidget: boolean;
  hasBookingSignal: boolean;
} {
  const hints: string[] = [];

  const detectors: Array<[string, RegExp]> = [
    ["WordPress", /wp-content|wp-includes|wordpress/i],
    ["Shopify", /cdn\.shopify\.com|myshopify/i],
    ["Wix", /wixstatic\.com|wix\.com/i],
    ["Webflow", /webflow\.com|w-mod-js/i],
    ["Squarespace", /squarespace/i],
    ["Next.js", /__next|_next\/static/i],
    ["React", /data-reactroot|react-dom/i],
    ["WooCommerce", /woocommerce/i],
    ["Google Tag Manager", /googletagmanager\.com/i],
    ["HubSpot", /hs-scripts\.com|hubspot/i],
    ["Intercom", /intercom\.io|widget\.intercom/i],
    ["Tawk.to", /embed\.tawk\.to/i],
    ["Crisp Chat", /client\.crisp\.chat/i],
    ["Calendly", /calendly\.com/i],
    ["Razorpay", /razorpay/i],
    ["Stripe", /js\.stripe\.com/i],
  ];

  for (const [label, regex] of detectors) {
    if (regex.test(contentLower)) {
      hints.push(label);
    }
  }

  const hasWhatsAppWidget = /wa\.me\/|api\.whatsapp\.com|whatsapp/i.test(contentLower);
  const hasChatWidget =
    /intercom|tawk\.to|crisp\.chat|drift|livechat|zendesk/i.test(contentLower);
  const hasBookingSignal =
    /calendly|cal\.com|book appointment|book a demo|schedule appointment/i.test(
      contentLower
    );

  return { hints, hasWhatsAppWidget, hasChatWidget, hasBookingSignal };
}

function truncateClean(text: string): string {
  const compact = text
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return compact.slice(0, MAX_SNIPPET_LENGTH);
}

/**
 * Scrapes a prospect website using Jina Reader first (LLM-optimized markdown),
 * with automatic fallback to Cheerio HTML parsing if Jina is unavailable or fails.
 */
export async function scrapeProspectWebsite(
  rawUrl: string
): Promise<ScrapedSiteResult | null> {
  const normalizedUrl = /^https?:\/\//i.test(rawUrl.trim())
    ? rawUrl.trim()
    : `https://${rawUrl.trim()}`;

  if (!isSafePublicUrl(normalizedUrl)) {
    logger.warn({ url: normalizedUrl }, "Skipping unsafe/non-public URL for scraping");
    return null;
  }

  const hasHttps = normalizedUrl.startsWith("https://");

  // Strategy 1: Jina Reader API
  try {
    const jinaUrl = `https://r.jina.ai/${normalizedUrl}`;
    const headers: Record<string, string> = {
      Accept: "text/plain",
      "X-Return-Format": "markdown",
    };
    if (env.JINA_READER_API_KEY) {
      headers.Authorization = `Bearer ${env.JINA_READER_API_KEY}`;
    }

    const res = await fetchWithRetry(jinaUrl, {
      method: "GET",
      headers,
      timeoutMs: env.SCRAPE_TIMEOUT_MS,
      retries: 1,
    });

    if (res.ok) {
      const markdown = await res.text();
      if (markdown.trim().length > 120) {
        const titleMatch = markdown.match(/^Title:\s*(.+)$/m);
        const tech = detectTechHints(markdown.toLowerCase());
        return {
          url: normalizedUrl,
          scraperUsed: "JINA",
          title: titleMatch?.[1]?.trim(),
          textSnippet: truncateClean(markdown),
          techStackHints: tech.hints,
          signals: {
            hasHttps,
            hasWhatsAppWidget: tech.hasWhatsAppWidget,
            hasChatWidget: tech.hasChatWidget,
            hasBookingSignal: tech.hasBookingSignal,
          },
        };
      }
    }
  } catch (err) {
    logger.debug({ url: normalizedUrl, err }, "Jina Reader failed; trying Cheerio");
  }

  // Strategy 2: Direct HTML fetch + Cheerio parser
  try {
    const res = await fetchWithRetry(normalizedUrl, {
      method: "GET",
      timeoutMs: env.SCRAPE_TIMEOUT_MS,
      retries: 1,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; RapidTechResearchBot/1.0; +https://rapidtechlabs.in)",
        Accept: "text/html,application/xhtml+xml",
      },
    });

    if (!res.ok) {
      logger.warn(
        { url: normalizedUrl, status: res.status },
        "Cheerio website fetch returned non-OK status"
      );
      return null;
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html")) {
      return null;
    }

    const html = await res.text();
    const tech = detectTechHints(html.toLowerCase());

    const $ = cheerio.load(html);
    const title = $("title").first().text().trim() || undefined;
    const metaDescription =
      $('meta[name="description"]').attr("content")?.trim() || undefined;

    $("script, style, noscript, svg, iframe, footer nav").remove();

    const headings = $("h1, h2, h3")
      .map((_i, el) => $(el).text().trim())
      .get()
      .filter(Boolean)
      .slice(0, 20);

    const bodyText = $("body").text();
    const combined = [
      title ? `Title: ${title}` : "",
      metaDescription ? `Description: ${metaDescription}` : "",
      headings.length > 0 ? `Headings: ${headings.join(" | ")}` : "",
      bodyText,
    ]
      .filter(Boolean)
      .join("\n\n");

    return {
      url: normalizedUrl,
      scraperUsed: "CHEERIO",
      title,
      metaDescription,
      textSnippet: truncateClean(combined),
      techStackHints: tech.hints,
      signals: {
        hasHttps,
        hasWhatsAppWidget: tech.hasWhatsAppWidget,
        hasChatWidget: tech.hasChatWidget,
        hasBookingSignal: tech.hasBookingSignal,
      },
    };
  } catch (err) {
    logger.warn({ url: normalizedUrl, err }, "Cheerio scrape fallback failed");
    return null;
  }
}
