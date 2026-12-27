import type { Lead } from "@prisma/client";
import { z } from "zod";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { asStringArray } from "../../db/mappers";
import { RAPIDTECH_OFFERINGS } from "../../types/domain";
import { isCorporateDomain, normalizeDomain } from "../../utils/normalize";
import { generateStructuredJson, isGeminiConfigured } from "../research/geminiClient";

export type LeadScoreTier = "HOT" | "WARM" | "COLD";

export interface LeadScoreBreakdown {
  totalScore: number; // 0-100
  deterministicScore: number; // 0-60
  aiScore: number; // 0-40
  tier: LeadScoreTier;
  reasons: string[];
  scoredWithGemini: boolean;
  scoredAt: string;
}

const AiLeadScoreSchema = z.object({
  score: z.number().int().min(0).max(40),
  reasons: z.array(z.string().min(3).max(160)).max(4),
});

const HIGH_VALUE_COUNTRIES = new Set([
  "US",
  "CA",
  "GB",
  "AU",
  "NZ",
  "DE",
  "NL",
  "SE",
  "CH",
  "AT",
  "IE",
  "AE",
  "SA",
  "SG",
  "IT",
  "FR",
  "ES",
  "IN",
]);

const DECISION_MAKER_TITLE_RX =
  /\b(ceo|chief executive|founder|co-founder|cofounder|cto|chief technology|managing director|owner|partner|president|director|principal|medical director|vp engineering|head of)\b/i;

function computeDeterministicScore(lead: Lead): {
  score: number;
  reasons: string[];
} {
  let score = 0;
  const reasons: string[] = [];

  // 1. Contactability & Email Verification (0-25)
  if (lead.contactEmail) {
    const domain = normalizeDomain(lead.contactEmail.split("@")[1]);
    if (lead.contactEmailVerified) {
      score += 20;
      reasons.push("Verified business email (+20)");
    } else if (isCorporateDomain(domain)) {
      score += 12;
      reasons.push("Corporate domain email present (+12)");
    } else {
      score += 6;
      reasons.push("Public email found (+6)");
    }
  }
  if (lead.contactWhatsapp || lead.contactPhoneE164) {
    score += 5;
    reasons.push("Direct phone/WhatsApp available (+5)");
  }

  // 2. Decision-Maker Seniority (0-15)
  if (lead.contactTitle && DECISION_MAKER_TITLE_RX.test(lead.contactTitle)) {
    score += 15;
    reasons.push(`Decision-maker title: ${lead.contactTitle} (+15)`);
  } else if (lead.contactFullName) {
    score += 5;
    reasons.push("Named contact identified (+5)");
  }

  // 3. Target Market Fit (0-10)
  if (lead.countryCode && HIGH_VALUE_COUNTRIES.has(lead.countryCode.toUpperCase())) {
    score += 10;
    reasons.push(`Priority global market: ${lead.country ?? lead.countryCode} (+10)`);
  } else if (lead.country) {
    score += 5;
    reasons.push(`Global market identified: ${lead.country} (+5)`);
  }

  // 4. Web Presence & Opportunity Signals (0-10)
  if (lead.website) {
    score += 5;
    reasons.push("Active business website (+5)");
  }
  const techGaps = asStringArray(lead.researchTechGaps);
  if (techGaps.length > 0) {
    score += 5;
    reasons.push(`${techGaps.length} digital/tech gaps detected (+5)`);
  }

  return { score: Math.min(60, score), reasons };
}

function tierFromScore(score: number): LeadScoreTier {
  if (score >= 75) return "HOT";
  if (score >= 45) return "WARM";
  return "COLD";
}

/**
 * Calculates a 0–100 AI B2B lead score combining deterministic contact/ICP
 * signals (0–60) with Gemini AI buying-intent & offer-fit scoring (0–40).
 */
export async function scoreB2BLead(
  lead: Lead,
  useGemini: boolean = true
): Promise<LeadScoreBreakdown> {
  const deterministic = computeDeterministicScore(lead);
  let aiScore = 0;
  let aiReasons: string[] = [];
  let scoredWithGemini = false;

  if (useGemini && isGeminiConfigured()) {
    try {
      const offer = lead.researchMatchedOffer
        ? RAPIDTECH_OFFERINGS[lead.researchMatchedOffer]
        : undefined;

      const { data } = await generateStructuredJson({
        model: env.GEMINI_MODEL_RESEARCH,
        temperature: 0.2,
        systemInstruction: `You are a senior B2B Lead Qualification & Scoring Engine for ${env.COMPANY_NAME} (${env.COMPANY_DOMAIN}).
RapidTech Labs sells custom websites, AI SaaS products, custom ERPs, e-commerce platforms, WhatsApp Business API automation, RapidCare (HMS for clinics/hospitals), PaperGen (AI question paper generator), and RapidChat AI.
Score how strongly this prospect fits RapidTech Labs' ICP from 0 to 40 (strictly integer):
- 30-40: Strong buyer fit (growing company, clear software/AI/automation need, right size & decision-maker).
- 18-29: Moderate fit (partial signals, reasonable industry/market).
- 0-17: Weak fit (tiny/irrelevant business or missing key context).
Return JSON: { "score": number, "reasons": string[] }`,
        prompt: `Company: ${lead.companyName}
Industry: ${lead.industry ?? "Unknown"}
Company Size: ${lead.companySize ?? (lead.employeeCount ? `${lead.employeeCount} employees` : "Unknown")}
Location: ${[lead.city, lead.country].filter(Boolean).join(", ") || "Unknown"}
Decision Maker: ${lead.contactFullName ?? "Unknown"} (${lead.contactTitle ?? "Unknown"})
Website: ${lead.website ?? "None"}
Matched Offer: ${offer ? offer.name : "TBD"}
Research Summary: ${lead.researchSummary ?? "Not researched yet"}
Tech Gaps: ${asStringArray(lead.researchTechGaps).join("; ") || "None"}
Pain Points: ${asStringArray(lead.researchPainPoints).join("; ") || "None"}
Google Rating: ${lead.rating ?? "N/A"} (${lead.reviewCount ?? 0} reviews)`,
        schema: AiLeadScoreSchema,
      });

      aiScore = data.score;
      aiReasons = data.reasons;
      scoredWithGemini = true;
    } catch (err) {
      logger.warn({ leadId: lead.id, err }, "Gemini lead scoring failed; using heuristic score");
    }
  }

  // Heuristic fallback when Gemini is not configured or unavailable
  if (!scoredWithGemini) {
    let heuristic = 12;
    if (lead.researchMatchedOffer) {
      heuristic += 10;
      aiReasons.push(`Matched RapidTech offer: ${lead.researchMatchedOffer}`);
    }
    if (lead.employeeCount && lead.employeeCount >= 10 && lead.employeeCount <= 500) {
      heuristic += 8;
      aiReasons.push("Ideal SMB/mid-market team size");
    } else if (lead.companySize) {
      heuristic += 5;
      aiReasons.push(`Company size: ${lead.companySize}`);
    }
    if (lead.rating && lead.rating >= 4.0) {
      heuristic += 5;
      aiReasons.push(`Established business reputation (${lead.rating}★)`);
    }
    aiScore = Math.min(40, heuristic);
  }

  const totalScore = Math.min(100, deterministic.score + aiScore);

  return {
    totalScore,
    deterministicScore: deterministic.score,
    aiScore,
    tier: tierFromScore(totalScore),
    reasons: [...deterministic.reasons, ...aiReasons].slice(0, 8),
    scoredWithGemini,
    scoredAt: new Date().toISOString(),
  };
}
