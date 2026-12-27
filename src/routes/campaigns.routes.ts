import type { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/database";
import { mapCampaign } from "../db/mappers";
import { requireAdminAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { validateBody } from "../middleware/validate";
import { LeadDiscoveryService } from "../services/discovery/leadDiscovery.service";

const router = Router();
const discoveryService = new LeadDiscoveryService();

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const OfferKeyEnum = z.enum([
  "RAPIDCARE",
  "PAPERGEN",
  "RAPIDCHAT_AI",
  "CUSTOM_WEBSITE",
  "AI_SAAS",
  "CUSTOM_ERP",
  "ECOMMERCE",
  "WHATSAPP_API",
]);

const DEFAULT_TITLES = [
  "Founder",
  "Co-Founder",
  "CEO",
  "Managing Director",
  "Director",
  "CTO",
  "Owner",
  "Principal",
  "Medical Director",
];

const CreateCampaignSchema = z.object({
  name: z.string().min(2).max(160),
  description: z.string().max(1000).optional(),
  targeting: z.object({
    countries: z.array(z.string().min(1)).min(1),
    cities: z.array(z.string()).default([]),
    industries: z.array(z.string().min(1)).min(1),
    companySizes: z.array(z.string()).default([]),
    keywords: z.array(z.string()).default([]),
    jobTitles: z.array(z.string()).optional(),
    preferredOffer: OfferKeyEnum.optional(),
  }),
  discovery: z
    .object({
      sources: z
        .array(z.enum(["APOLLO", "GOOGLE_PLACES", "MANUAL"]))
        .min(1)
        .default(["APOLLO", "GOOGLE_PLACES"]),
      maxLeads: z.number().int().min(1).max(1000).default(100),
      apolloFilters: z.record(z.unknown()).optional(),
    })
    .default({}),
  outreach: z
    .object({
      channels: z
        .array(z.enum(["EMAIL", "WHATSAPP"]))
        .min(1)
        .default(["EMAIL", "WHATSAPP"]),
      modeOverride: z.enum(["AUTOPILOT", "APPROVAL"]).optional(),
      maxSequenceSteps: z.number().int().min(1).max(5).default(3),
      followupDays: z.array(z.number().int().min(0).max(60)).default([0, 3, 7]),
      businessHourStart: z.number().int().min(0).max(23).default(9),
      businessHourEnd: z.number().int().min(1).max(24).default(17),
      allowWeekends: z.boolean().default(false),
      dailySendLimit: z.number().int().min(1).max(1000).default(60),
      whatsappTemplatePrefix: z.string().max(64).optional(),
    })
    .default({}),
});

const UpdateCampaignSchema = z.object({
  name: z.string().min(2).max(160).optional(),
  description: z.string().max(1000).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED", "ARCHIVED"]).optional(),
  outreach: z
    .object({
      modeOverride: z.enum(["AUTOPILOT", "APPROVAL"]).optional(),
      dailySendLimit: z.number().int().min(1).max(1000).optional(),
      channels: z.array(z.enum(["EMAIL", "WHATSAPP"])).min(1).optional(),
    })
    .optional(),
});

const TriggerDiscoverySchema = z.object({
  maxLeads: z.number().int().min(1).max(500).optional(),
});

router.use(requireAdminAuth);

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.campaign.findMany({
      orderBy: { createdAt: "desc" },
    });
    const data = rows.map(mapCampaign);
    res.json({ data, count: data.length });
  })
);

router.post(
  "/",
  validateBody(CreateCampaignSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof CreateCampaignSchema>;
    const created = await prisma.campaign.create({
      data: {
        name: body.name,
        description: body.description ?? null,
        targetCountries: body.targeting.countries,
        targetCities: body.targeting.cities,
        targetIndustries: body.targeting.industries,
        targetCompanySizes: body.targeting.companySizes,
        targetKeywords: body.targeting.keywords,
        targetJobTitles: body.targeting.jobTitles ?? DEFAULT_TITLES,
        preferredOffer: body.targeting.preferredOffer ?? null,
        discoverySources: body.discovery.sources,
        maxLeads: body.discovery.maxLeads,
        apolloFilters: (body.discovery.apolloFilters ?? undefined) as
          | Prisma.InputJsonValue
          | undefined,
        outreachChannels: body.outreach.channels,
        modeOverride: body.outreach.modeOverride ?? null,
        maxSequenceSteps: body.outreach.maxSequenceSteps,
        followupDays: body.outreach.followupDays,
        businessHourStart: body.outreach.businessHourStart,
        businessHourEnd: body.outreach.businessHourEnd,
        allowWeekends: body.outreach.allowWeekends,
        dailySendLimit: body.outreach.dailySendLimit,
        whatsappTemplatePrefix: body.outreach.whatsappTemplatePrefix ?? null,
      },
    });
    res.status(201).json({ data: mapCampaign(created) });
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid campaign id", 400);
    }
    const row = await prisma.campaign.findUnique({ where: { id } });
    if (!row) {
      throw new AppError("Campaign not found", 404);
    }
    res.json({ data: mapCampaign(row) });
  })
);

router.patch(
  "/:id",
  validateBody(UpdateCampaignSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid campaign id", 400);
    }

    const exists = await prisma.campaign.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) {
      throw new AppError("Campaign not found", 404);
    }

    const body = req.body as z.infer<typeof UpdateCampaignSchema>;
    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.outreach?.modeOverride !== undefined
          ? { modeOverride: body.outreach.modeOverride }
          : {}),
        ...(body.outreach?.dailySendLimit !== undefined
          ? { dailySendLimit: body.outreach.dailySendLimit }
          : {}),
        ...(body.outreach?.channels !== undefined
          ? { outreachChannels: body.outreach.channels }
          : {}),
      },
    });

    res.json({ data: mapCampaign(updated) });
  })
);

router.post(
  "/:id/discover",
  validateBody(TriggerDiscoverySchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid campaign id", 400);
    }
    const result = await discoveryService.discoverForCampaign(id, req.body.maxLeads);
    res.json({ data: result });
  })
);

export default router;
