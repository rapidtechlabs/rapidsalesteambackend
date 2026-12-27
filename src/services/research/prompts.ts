import { z } from "zod";
import { env } from "../../config/env";
import { RAPIDTECH_OFFERINGS, type OfferKey, type SupportedLanguage } from "../../types/domain";
import { getMandatoryOptOutLine } from "../../utils/compliance";

export const ResearchAnalysisSchema = z.object({
  businessModel: z.string().min(3).max(400),
  summary: z.string().min(10).max(900),
  techGaps: z.array(z.string().min(2)).max(8),
  painPoints: z.array(z.string().min(2)).max(8),
  personalizationHooks: z.array(z.string().min(2)).max(6),
  matchedOffer: z.enum([
    "RAPIDCARE",
    "PAPERGEN",
    "RAPIDCHAT_AI",
    "CUSTOM_WEBSITE",
    "AI_SAAS",
    "CUSTOM_ERP",
    "ECOMMERCE",
    "WHATSAPP_API",
  ]),
  matchConfidence: z.number().min(0).max(1),
  matchReason: z.string().min(5).max(500),
});

export type ResearchAnalysisOutput = z.infer<typeof ResearchAnalysisSchema>;

export const EmailSequenceStepSchema = z.object({
  stepIndex: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  dayOffset: z.number().int().min(0).max(30),
  subject: z.string().min(3).max(180),
  bodyText: z.string().min(40).max(2500),
});

export const WhatsAppSequenceStepSchema = z.object({
  stepIndex: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  dayOffset: z.number().int().min(0).max(30),
  templateName: z.string().min(2).max(100),
  templateParams: z.array(z.string().min(1).max(300)).max(6),
  bodyText: z.string().min(20).max(1200),
});

export const OutreachSequenceSchema = z.object({
  emailSequence: z.array(EmailSequenceStepSchema).max(3),
  whatsappSequence: z.array(WhatsAppSequenceStepSchema).max(3),
});

export type OutreachSequenceOutput = z.infer<typeof OutreachSequenceSchema>;

const LANGUAGE_NAME_MAP: Record<SupportedLanguage, string> = {
  en: "English",
  ar: "Arabic (Modern Standard / polite business Arabic)",
  es: "Spanish (professional business register, usted)",
  de: "German (formal business register, Sie)",
  fr: "French (formal business register, vous)",
  hi: "Hindi (clean professional Hinglish/Devanagari business register suitable for Indian founders/directors)",
  mr: "Marathi (polite, respectful business Marathi suitable for Maharashtra institute/clinic owners)",
  pt: "Portuguese (polite business register)",
};

export function buildOfferingCatalogPromptBlock(): string {
  return Object.values(RAPIDTECH_OFFERINGS)
    .map(
      (offer) =>
        `- ${offer.key}: ${offer.name} (${offer.category}) | Ideal for: ${offer.idealFor.join(", ")} | Summary: ${offer.summary} | Typical range: ${offer.typicalStartingRangeUSD} | Timeline: ${offer.typicalTimeline}`
    )
    .join("\n");
}

export function buildResearchSystemPrompt(): string {
  return `You are a Principal B2B Sales Research Analyst for ${env.COMPANY_NAME} (${env.COMPANY_DOMAIN}).
Our core differentiators: bi-weekly sprints, 100% client IP ownership, and dedicated SLA support.

RapidTech Labs Product & Service Catalog:
${buildOfferingCatalogPromptBlock()}

Matching rules:
- Hospitals, clinics, dental centers, diagnostic labs -> prioritize RAPIDCARE (or WHATSAPP_API if they only need booking/reminders).
- Coaching institutes, academies, schools, educators -> prioritize PAPERGEN.
- Startups/SaaS needing AI support/sales bots -> RAPIDCHAT_AI.
- Startups/founders building a new product -> AI_SAAS.
- Wholesale, manufacturing, logistics, multi-branch retail -> CUSTOM_ERP or ECOMMERCE.
- SMBs with outdated/basic sites -> CUSTOM_WEBSITE or WHATSAPP_API.

Be factual, grounded strictly in the provided website/metadata evidence, and avoid hallucinating revenue or fake metrics. Return valid JSON only.`;
}

export function buildSequenceSystemPrompt(params: {
  language: SupportedLanguage;
  culturalTone: string;
  matchedOffer: OfferKey;
  regime: string;
  includeEmail: boolean;
  includeWhatsApp: boolean;
  followupDays: number[];
}): string {
  const offer = RAPIDTECH_OFFERINGS[params.matchedOffer];
  const langName = LANGUAGE_NAME_MAP[params.language] ?? "English";
  const optOutLine = getMandatoryOptOutLine(params.language);

  return `You are a Senior Global B2B Account Executive writing on behalf of ${env.COMPANY_NAME} (${env.COMPANY_DOMAIN}).

Value proposition to weave in subtly (never spammy):
- Bi-weekly agile sprints with visible demos every 2 weeks
- 100% IP ownership transferred to the client
- Dedicated SLA support after launch

Primary offer to pitch: ${offer.name}
Offer summary: ${offer.summary}
Booking link (use ONLY as a soft CTA in Step 1/2/3 when appropriate, never pushy): ${env.BOOKING_URL}

LANGUAGE & CULTURAL RULES:
- Write ALL subjects and body copy strictly in ${langName}.
- Cultural tone: ${params.culturalTone}.
- Compliance regime: ${params.regime}. Never make exaggerated claims or fake urgency.
- Avoid spam trigger words ("FREE!!!", "GUARANTEED", "ACT NOW", excessive punctuation).
- Every message MUST include this localized opt-out sentence near the end: "${optOutLine}"

SEQUENCE STRUCTURE:
- Day ${params.followupDays[0] ?? 0} (stepIndex: 0): Hyper-personalized opener referencing a concrete detail/gap from the prospect research + 1 clear question CTA. Keep Email under 110 words and WhatsApp under 60 words.
- Day ${params.followupDays[1] ?? 3} (stepIndex: 1): Short value-add follow-up highlighting speed (bi-weekly sprints), 100% IP ownership, or a concrete workflow win relevant to ${offer.name}. Keep Email under 85 words.
- Day ${params.followupDays[2] ?? 7} (stepIndex: 2): Respectful break-up / low-friction offer to share a 2-minute tailored walkthrough or schedule a brief chat. Keep Email under 75 words.

CHANNEL RULES:
- Include emailSequence: ${params.includeEmail ? "3 items (stepIndex 0, 1, 2)" : "empty array []"}.
- Include whatsappSequence: ${params.includeWhatsApp ? "3 items (stepIndex 0, 1, 2) using templateName pattern 'rtl_<offer>_step<1|2|3>_<lang>'" : "empty array []"}.

Return valid JSON only matching the requested schema.`;
}
