import type {
  LeadStatus,
  OfferKey,
  Prisma,
  SupportedLanguage,
} from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/database";
import { mapConversationState, mapLead, mapMessageLog } from "../db/mappers";
import { requireAdminAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { validateQuery } from "../middleware/validate";

const router = Router();
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ListLeadsQuerySchema = z.object({
  campaignId: z.string().optional(),
  status: z.string().optional(),
  countryCode: z.string().max(2).optional(),
  language: z.string().max(5).optional(),
  matchedOffer: z.string().optional(),
  search: z.string().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

router.use(requireAdminAuth);

router.get(
  "/",
  validateQuery(ListLeadsQuerySchema),
  asyncHandler(async (req, res) => {
    const {
      campaignId,
      status,
      countryCode,
      language,
      matchedOffer,
      search,
      page,
      limit,
    } = req.query as unknown as z.infer<typeof ListLeadsQuerySchema>;

    const where: Prisma.LeadWhereInput = {};
    if (campaignId && UUID_REGEX.test(campaignId)) {
      where.campaignId = campaignId;
    }
    if (status) where.status = status as LeadStatus;
    if (countryCode) where.countryCode = countryCode.toUpperCase();
    if (language) where.language = language as SupportedLanguage;
    if (matchedOffer) where.researchMatchedOffer = matchedOffer as OfferKey;
    if (search) {
      where.OR = [
        { companyName: { contains: search } },
        { contactEmail: { contains: search } },
        { contactFullName: { contains: search } },
        { city: { contains: search } },
        { normalizedDomain: { contains: search } },
      ];
    }

    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.lead.count({ where }),
    ]);

    res.json({
      data: rows.map(mapLead),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid lead id", 400);
    }

    const [lead, messages, conversation] = await Promise.all([
      prisma.lead.findUnique({ where: { id } }),
      prisma.messageLog.findMany({
        where: { leadId: id },
        orderBy: { createdAt: "asc" },
      }),
      prisma.conversationState.findUnique({ where: { leadId: id } }),
    ]);

    if (!lead) {
      throw new AppError("Lead not found", 404);
    }

    res.json({
      data: {
        lead: mapLead(lead),
        messages: messages.map(mapMessageLog),
        conversation: conversation ? mapConversationState(conversation) : null,
      },
    });
  })
);

export default router;
