import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/database";
import { mapConversationState } from "../db/mappers";
import { requireAdminAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { validateBody } from "../middleware/validate";

const router = Router();
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TakeoverSchema = z.object({
  humanTakeover: z.boolean().optional(),
  paused: z.boolean().optional(),
  pausedReason: z.string().max(240).optional(),
});

router.use(requireAdminAuth);

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.conversationState.findMany({
      orderBy: [{ lastMessageAt: "desc" }, { updatedAt: "desc" }],
      take: 100,
      include: { lead: true },
    });

    const data = rows.map(mapConversationState);
    res.json({ data, count: data.length });
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid conversation id", 400);
    }

    const conv = await prisma.conversationState.findUnique({
      where: { id },
      include: { lead: true },
    });
    if (!conv) {
      throw new AppError("Conversation not found", 404);
    }

    res.json({ data: mapConversationState(conv) });
  })
);

router.post(
  "/:id/takeover",
  validateBody(TakeoverSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id ?? "";
    if (!UUID_REGEX.test(id)) {
      throw new AppError("Invalid conversation id", 400);
    }

    const exists = await prisma.conversationState.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) {
      throw new AppError("Conversation not found", 404);
    }

    const updated = await prisma.conversationState.update({
      where: { id },
      data: {
        ...(req.body.humanTakeover !== undefined
          ? { humanTakeover: req.body.humanTakeover }
          : {}),
        ...(req.body.paused !== undefined ? { paused: req.body.paused } : {}),
        ...(req.body.pausedReason !== undefined
          ? { pausedReason: req.body.pausedReason }
          : {}),
      },
      include: { lead: true },
    });

    res.json({ data: mapConversationState(updated) });
  })
);

export default router;
