import { Router } from "express";
import { asyncHandler } from "../middleware/errorHandler";
import { unsubscribeLeadByToken } from "../services/compliance/suppression.service";

const router = Router();

/**
 * Public unsubscribe endpoint linked inside outbound emails (GDPR / CAN-SPAM).
 */
router.get(
  "/unsubscribe",
  asyncHandler(async (req, res) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const result = await unsubscribeLeadByToken(token);

    if (!result.found) {
      res
        .status(404)
        .type("html")
        .send(
          `<!doctype html><html><body style="font-family:sans-serif;padding:48px;text-align:center;color:#334155;"><h2>Invalid or expired unsubscribe link</h2><p>You can also reply STOP to any message to opt out immediately.</p></body></html>`
        );
      return;
    }

    res
      .status(200)
      .type("html")
      .send(
        `<!doctype html><html><body style="font-family:sans-serif;padding:48px;text-align:center;color:#0f172a;"><h2>You have been unsubscribed</h2><p>All future outreach has been permanently halted for your organization.</p></body></html>`
      );
  })
);

/**
 * RFC 8058 One-Click Unsubscribe POST handler.
 */
router.post(
  "/unsubscribe",
  asyncHandler(async (req, res) => {
    const token =
      typeof req.query.token === "string"
        ? req.query.token
        : typeof req.body?.token === "string"
          ? req.body.token
          : "";

    const result = await unsubscribeLeadByToken(token);
    res.status(result.found ? 200 : 404).json({
      unsubscribed: result.found,
    });
  })
);

export default router;
