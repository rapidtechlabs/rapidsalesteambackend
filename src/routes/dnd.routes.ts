import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/database";
import { mapDndEntry } from "../db/mappers";
import { requireAdminAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { validateBody } from "../middleware/validate";
import {
  normalizeDomain,
  normalizeEmail,
  normalizePhoneE164,
} from "../utils/normalize";

const router = Router();

const AddDndSchema = z.object({
  identifierType: z.enum(["EMAIL", "PHONE", "DOMAIN"]),
  identifierValue: z.string().min(3).max(191),
  scope: z.enum(["GLOBAL", "EMAIL", "WHATSAPP"]).default("GLOBAL"),
  reason: z
    .enum([
      "UNSUBSCRIBE",
      "NOT_INTERESTED",
      "BOUNCE",
      "COMPLAINT",
      "MANUAL",
      "GDPR_ERASURE",
    ])
    .default("MANUAL"),
  originalMessage: z.string().max(1000).optional(),
});

router.use(requireAdminAuth);

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const entries = await prisma.dndList.findMany({
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const data = entries.map(mapDndEntry);
    res.json({ data, count: data.length });
  })
);

router.post(
  "/",
  validateBody(AddDndSchema),
  asyncHandler(async (req, res) => {
    const { identifierType, identifierValue, scope, reason, originalMessage } =
      req.body as z.infer<typeof AddDndSchema>;

    let normalized = identifierValue.trim().toLowerCase();
    if (identifierType === "EMAIL") {
      normalized = normalizeEmail(identifierValue) ?? normalized;
    } else if (identifierType === "DOMAIN") {
      normalized = normalizeDomain(identifierValue) ?? normalized;
    } else if (identifierType === "PHONE") {
      normalized = normalizePhoneE164(identifierValue).e164 ?? identifierValue.trim();
    }

    const entry = await prisma.dndList.upsert({
      where: {
        identifierType_identifierValue: {
          identifierType,
          identifierValue: normalized,
        },
      },
      create: {
        identifierType,
        identifierValue: normalized,
        scope,
        reason,
        originalMessage: originalMessage ?? null,
        addedBy: "ADMIN",
      },
      update: {
        scope,
        reason,
        originalMessage: originalMessage ?? null,
        addedBy: "ADMIN",
      },
    });

    res.status(201).json({ data: mapDndEntry(entry) });
  })
);

export default router;
