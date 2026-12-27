import nodemailer, { type Transporter } from "nodemailer";
import { Resend } from "resend";
import { env, type InboxConfig } from "../../config/env";
import { logger } from "../../config/logger";
import { releaseInboxSlot, reserveInboxSlot } from "./inboxRotator.service";

export interface SendEmailInput {
  to: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  unsubscribeToken: string;
  preferredInboxId?: string;
  inReplyTo?: string;
}

export interface SendEmailResult {
  provider: "SMTP" | "RESEND";
  providerMessageId: string;
  inboxId: string;
  senderEmail: string;
  senderDomain: string;
}

export class DailyCapReachedError extends Error {
  constructor(message = "All email inboxes reached their daily sending cap") {
    super(message);
    this.name = "DailyCapReachedError";
  }
}

const smtpTransporterCache = new Map<string, Transporter>();
let resendClient: Resend | null = null;

function getSmtpTransporter(inbox: InboxConfig): Transporter {
  const cached = smtpTransporterCache.get(inbox.id);
  if (cached) return cached;

  if (!inbox.smtpHost || !inbox.user || !inbox.pass) {
    throw new Error(
      `Inbox "${inbox.id}" is missing SMTP credentials (smtpHost/user/pass)`
    );
  }

  const transporter = nodemailer.createTransport({
    host: inbox.smtpHost,
    port: inbox.smtpPort ?? 465,
    secure: inbox.secure ?? (inbox.smtpPort ?? 465) === 465,
    auth: {
      user: inbox.user,
      pass: inbox.pass,
    },
    pool: true,
    maxConnections: 3,
    maxMessages: 50,
  });

  smtpTransporterCache.set(inbox.id, transporter);
  return transporter;
}

function getResendClient(): Resend {
  if (!env.RESEND_API_KEY) {
    throw new Error("RESEND_API_KEY is not configured");
  }
  if (!resendClient) {
    resendClient = new Resend(env.RESEND_API_KEY);
  }
  return resendClient;
}

export class EmailService {
  /**
   * Sends an outbound email through a rotated secondary-domain inbox while
   * enforcing daily caps (max 30/day/inbox) and RFC 8058 one-click unsubscribe headers.
   */
  public async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const reserved = await reserveInboxSlot(input.preferredInboxId);
    if (!reserved) {
      throw new DailyCapReachedError();
    }

    const { inbox } = reserved;
    const unsubscribeUrl = `${env.UNSUBSCRIBE_BASE_URL}?token=${encodeURIComponent(
      input.unsubscribeToken
    )}`;

    const complianceHeaders: Record<string, string> = {
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    };
    if (input.inReplyTo) {
      complianceHeaders["In-Reply-To"] = input.inReplyTo;
      complianceHeaders.References = input.inReplyTo;
    }

    const fromFormatted = `"${inbox.fromName}" <${inbox.email}>`;

    try {
      if (env.EMAIL_PROVIDER === "RESEND") {
        const resend = getResendClient();
        const response = await resend.emails.send({
          from: fromFormatted,
          to: input.to,
          subject: input.subject,
          text: input.bodyText,
          html: input.bodyHtml,
          replyTo: inbox.replyTo ?? inbox.email,
          headers: complianceHeaders,
        });

        if (response.error) {
          throw new Error(`Resend API error: ${response.error.message}`);
        }

        const messageId = response.data?.id ?? `resend-${Date.now()}`;
        logger.info(
          {
            provider: "RESEND",
            inboxId: inbox.id,
            to: input.to,
            usedToday: reserved.usedToday,
            dailyCap: reserved.dailyCap,
          },
          "Email sent via Resend"
        );

        return {
          provider: "RESEND",
          providerMessageId: messageId,
          inboxId: inbox.id,
          senderEmail: inbox.email,
          senderDomain: inbox.domain,
        };
      }

      // Default: SMTP via Nodemailer
      const transporter = getSmtpTransporter(inbox);
      const info = await transporter.sendMail({
        from: fromFormatted,
        to: input.to,
        replyTo: inbox.replyTo ?? inbox.email,
        subject: input.subject,
        text: input.bodyText,
        html: input.bodyHtml,
        headers: complianceHeaders,
      });

      logger.info(
        {
          provider: "SMTP",
          inboxId: inbox.id,
          to: input.to,
          usedToday: reserved.usedToday,
          dailyCap: reserved.dailyCap,
        },
        "Email sent via SMTP"
      );

      return {
        provider: "SMTP",
        providerMessageId: info.messageId || `smtp-${Date.now()}`,
        inboxId: inbox.id,
        senderEmail: inbox.email,
        senderDomain: inbox.domain,
      };
    } catch (err) {
      await releaseInboxSlot(inbox.id);
      throw err;
    }
  }
}
