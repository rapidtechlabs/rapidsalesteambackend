import { Router } from "express";
import { z } from "zod";
import { requireAdminAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { validateBody, validateQuery } from "../middleware/validate";
import { B2BLeadGenService } from "../services/discovery/b2bLeadGen.service";
import { verifyEmailAddress } from "../services/discovery/emailVerifier.service";

const router = Router();
const b2bLeadGen = new B2BLeadGenService();
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GenerateSchema = z.object({
  countries: z.array(z.string().min(2)).min(1),
  cities: z.array(z.string()).default([]),
  industries: z.array(z.string().min(2)).min(1),
  companySizes: z.array(z.string()).default([]),
  jobTitles: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
  domainTld: z.string().max(12).optional(),
  preferredOffer: z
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
  sources: z
    .array(z.enum(["APOLLO", "GOOGLE_PLACES"]))
    .min(1)
    .default(["APOLLO", "GOOGLE_PLACES"]),
  maxLeads: z.number().int().min(1).max(30).default(15),
  verifyEmails: z.boolean().default(true),
  scoreWithAi: z.boolean().default(true),
  autoResearch: z.boolean().default(true),
  autoQueueEmailOutreach: z.boolean().default(false),
  minScoreForOutreach: z.number().int().min(0).max(100).default(60),
});

const QualifiedQuerySchema = z.object({
  country: z.string().optional(),
  industry: z.string().optional(),
  companySize: z.string().optional(),
  jobTitle: z.string().optional(),
  tier: z.enum(["HOT", "WARM", "COLD"]).optional(),
  verifiedOnly: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
  domainTld: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

const VerifyEmailSchema = z.object({
  email: z.string().email(),
});

router.use(requireAdminAuth);

/**
 * Full AI-powered B2B lead generation pipeline:
 * Discover -> Enrich -> Verify Email -> AI Score -> Optional Compliant Outreach.
 */
router.post(
  "/generate",
  validateBody(GenerateSchema),
  asyncHandler(async (req, res) => {
    const result = await b2bLeadGen.generateB2BLeads(req.body);
    res.json({ data: result });
  })
);

/**
 * Lists saved qualified B2B leads sorted by AI lead score (0-100).
 */
router.get(
  "/qualified",
  validateQuery(QualifiedQuerySchema),
  asyncHandler(async (req, res) => {
    const filters = req.query as unknown as z.infer<typeof QualifiedQuerySchema>;
    const leads = await b2bLeadGen.listQualifiedLeads(filters);
    res.json({ data: leads, count: leads.length });
  })
);

/**
 * Verifies any single email address via authorized service (DNS MX + ZeroBounce / Hunter).
 */
router.post(
  "/verify-email",
  validateBody(VerifyEmailSchema),
  asyncHandler(async (req, res) => {
    const result = await verifyEmailAddress(req.body.email);
    res.json({ data: result });
  })
);

/**
 * Re-verifies email & recalculates AI Lead Score (0-100) for a saved lead.
 */
router.post(
  "/leads/:id/verify-and-score",
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid lead id", 400);
    }
    const result = await b2bLeadGen.verifyAndScoreLead(id, true);
    res.json({ data: result });
  })
);

export default router;
