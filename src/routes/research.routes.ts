import { Router } from "express";
import { z } from "zod";
import { mapLead } from "../db/mappers";
import { requireAdminAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { validateBody } from "../middleware/validate";
import { ResearchService } from "../services/research/research.service";

const router = Router();
const researchService = new ResearchService();
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LeadResearchBodySchema = z.object({
  generateDrafts: z.boolean().default(true),
});

const CampaignBatchSchema = z.object({
  limit: z.number().int().min(1).max(50).default(10),
  generateDrafts: z.boolean().default(true),
});

router.use(requireAdminAuth);

router.post(
  "/leads/:id",
  validateBody(LeadResearchBodySchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid lead id", 400);
    }

    const lead = await researchService.researchLead(id);
    let drafts = null;
    if (req.body.generateDrafts) {
      drafts = await researchService.generateOutreachSequence(id);
    }

    res.json({
      data: mapLead(lead),
      drafts,
    });
  })
);

router.post(
  "/leads/:id/drafts",
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid lead id", 400);
    }

    const drafts = await researchService.generateOutreachSequence(id);
    res.json({ data: drafts });
  })
);

router.post(
  "/campaigns/:id/batch",
  validateBody(CampaignBatchSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid campaign id", 400);
    }

    const result = await researchService.processCampaignBatch(
      id,
      req.body.limit,
      req.body.generateDrafts
    );
    res.json({ data: result });
  })
);

export default router;
