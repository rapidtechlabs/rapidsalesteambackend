import crypto from "crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { asyncHandler } from "../middleware/errorHandler";
import { ClosingAgentService } from "../services/closing/closingAgent.service";

const router = Router();
const closingAgent = new ClosingAgentService();

type RawBodyRequest = Request & { rawBody?: Buffer };

function verifyMetaSignature(req: RawBodyRequest): boolean {
  if (!env.WHATSAPP_APP_SECRET) {
    return env.NODE_ENV !== "production";
  }
  const sigHeader = req.headers["x-hub-signature-256"];
  if (typeof sigHeader !== "string" || !req.rawBody) {
    return false;
  }

  const expected =
    "sha256=" +
    crypto
      .createHmac("sha256", env.WHATSAPP_APP_SECRET)
      .update(req.rawBody)
      .digest("hex");

  const expectedBuf = Buffer.from(expected);
  const sigBuf = Buffer.from(sigHeader);
  if (expectedBuf.length !== sigBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, sigBuf);
}

/**
 * Meta WhatsApp Cloud API Webhook Verification (GET).
 */
router.get("/whatsapp", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (
    mode === "subscribe" &&
    env.WHATSAPP_WEBHOOK_VERIFY_TOKEN &&
    token === env.WHATSAPP_WEBHOOK_VERIFY_TOKEN
  ) {
    logger.info("Meta WhatsApp webhook verified");
    res.status(200).send(challenge);
    return;
  }

  res.status(403).json({ error: "Webhook verification failed" });
});

/**
 * Meta WhatsApp Cloud API Inbound Message Listener (POST).
 */
router.post(
  "/whatsapp",
  asyncHandler(async (req, res) => {
    if (!verifyMetaSignature(req as RawBodyRequest)) {
      res.status(403).json({ error: "Invalid WhatsApp webhook signature" });
      return;
    }

    // Acknowledge Meta quickly to prevent webhook retry storms
    res.status(200).json({ received: true });

    const body = req.body as {
      entry?: Array<{
        changes?: Array<{
          value?: {
            messages?: Array<{
              id?: string;
              from?: string;
              type?: string;
              text?: { body?: string };
              button?: { text?: string };
              interactive?: { button_reply?: { title?: string } };
            }>;
          };
        }>;
      }>;
    };

    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const messages = change.value?.messages ?? [];
        for (const msg of messages) {
          const from = msg.from ? `+${msg.from.replace(/^\+/, "")}` : undefined;
          const text =
            msg.text?.body ??
            msg.button?.text ??
            msg.interactive?.button_reply?.title;

          if (!from || !text) continue;

          try {
            await closingAgent.handleInboundMessage({
              channel: "WHATSAPP",
              fromAddress: from,
              text,
              providerMessageId: msg.id,
            });
          } catch (err) {
            logger.error(
              { err, from, msgId: msg.id },
              "Failed to process inbound WhatsApp reply"
            );
          }
        }
      }
    }
  })
);

const InboundEmailWebhookSchema = z.object({
  from: z.string().min(3),
  subject: z.string().optional(),
  text: z.string().min(1),
  messageId: z.string().optional(),
  inReplyTo: z.string().optional(),
});

/**
 * Inbound Email Reply Webhook (supports Resend / Postmark / Mailgun / custom relay).
 */
router.post(
  "/email",
  asyncHandler(async (req, res) => {
    if (env.EMAIL_WEBHOOK_SECRET) {
      const provided =
        (req.headers["x-webhook-secret"] as string | undefined) ??
        req.headers.authorization?.replace(/^Bearer\s+/i, "");

      const expectedBuf = Buffer.from(env.EMAIL_WEBHOOK_SECRET);
      const providedBuf = Buffer.from(provided ?? "");
      if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
      ) {
        res.status(403).json({ error: "Invalid email webhook secret" });
        return;
      }
    } else if (env.NODE_ENV === "production") {
      res.status(503).json({ error: "EMAIL_WEBHOOK_SECRET must be set in production" });
      return;
    }

    const parsed = InboundEmailWebhookSchema.safeParse({
      from: req.body.from ?? req.body.sender ?? req.body.data?.from,
      subject: req.body.subject ?? req.body.data?.subject,
      text: req.body.text ?? req.body.strippedText ?? req.body.data?.text,
      messageId: req.body.messageId ?? req.body.data?.message_id,
      inReplyTo: req.body.inReplyTo ?? req.body.data?.in_reply_to,
    });

    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid inbound email payload",
        details: parsed.error.flatten(),
      });
      return;
    }

    // Extract plain email if formatted as "Name <user@domain.com>"
    const angleMatch = parsed.data.from.match(/<([^>]+)>/);
    const cleanFrom = (angleMatch?.[1] ?? parsed.data.from).trim();

    const result = await closingAgent.handleInboundMessage({
      channel: "EMAIL",
      fromAddress: cleanFrom,
      subject: parsed.data.subject,
      text: parsed.data.text,
      providerMessageId: parsed.data.messageId,
      inReplyTo: parsed.data.inReplyTo,
    });

    res.json({ received: true, data: result });
  })
);

export default router;
