import { Router } from "express";
import { z } from "zod";
import { requireAdminAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { validateBody } from "../middleware/validate";
import {
  INTEREST_PRESETS,
  SmartFinderService,
} from "../services/discovery/smartFinder.service";

const router = Router();
const smartFinder = new SmartFinderService();
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SmartFinderSearchSchema = z.object({
  offerKey: z
    .enum([
      "RAPIDCARE",
      "PAPERGEN",
      "RAPIDCHAT_AI",
      "CUSTOM_WEBSITE",
      "AI_SAAS",
      "CUSTOM_ERP",
      "ECOMMERCE",
      "WHATSAPP_API",
    ])
    .optional(),
  customInterest: z.string().max(120).optional(),
  country: z.string().min(2).max(80),
  city: z.string().max(80).optional(),
  customKeywords: z.array(z.string().max(60)).max(10).optional(),
  sources: z
    .array(z.enum(["APOLLO", "GOOGLE_PLACES"]))
    .min(1)
    .default(["GOOGLE_PLACES", "APOLLO"]),
  maxLeads: z.number().int().min(1).max(30).default(10),
  autoEnrichContacts: z.boolean().default(true),
  autoResearch: z.boolean().default(true),
});

router.use(requireAdminAuth);

/**
 * Returns RapidTech Labs interest presets so sales reps can find clients in 1 click.
 */
router.get("/presets", (_req, res) => {
  res.json({ data: INTEREST_PRESETS });
});

/**
 * 1-Click Smart Lead Finder: discovers businesses by interest + location,
 * extracts public emails/WhatsApp/socials from their websites, and optionally
 * runs Gemini AI research automatically.
 */
router.post(
  "/search",
  validateBody(SmartFinderSearchSchema),
  asyncHandler(async (req, res) => {
    const result = await smartFinder.findAndEnrichClients(req.body);
    res.json({ data: result });
  })
);

/**
 * 1-Click Contact Enrichment for a single lead's website.
 */
router.post(
  "/enrich-lead/:id",
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid lead id", 400);
    }
    const result = await smartFinder.enrichLeadFromWebsite(id);
    res.json({ data: result });
  })
);

export default router;
