import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { ClosingAgentService } from "../closing/closingAgent.service";

/**
 * Strips quoted email history (`On ... wrote:`, `> ...`) so Gemini only analyzes
 * the prospect's latest reply text.
 */
function stripQuotedReply(rawText: string): string {
  const lines = rawText.replace(/\r/g, "").split("\n");
  const clean: string[] = [];

  for (const line of lines) {
    if (/^On .+ wrote:\s*$/i.test(line.trim())) break;
    if (/^From:\s.+/i.test(line.trim()) && clean.length > 0) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim())) break;
    if (line.trimStart().startsWith(">")) continue;
    clean.push(line);
  }

  return clean.join("\n").trim() || rawText.trim();
}

/**
 * Free IMAP reply poller using the same email + App Password as SMTP.
 * Periodically checks for UNSEEN emails and feeds matching lead replies into
 * ClosingAgentService — eliminating any need for paid inbound email webhooks.
 */
export class ImapReplyPollerService {
  private readonly closingAgent: ClosingAgentService;
  private timer: NodeJS.Timeout | null = null;
  private polling = false;

  constructor(closingAgent: ClosingAgentService = new ClosingAgentService()) {
    this.closingAgent = closingAgent;
  }

  public isConfigured(): boolean {
    return Boolean(
      env.IMAP_ENABLED && env.SMTP_EMAIL && env.SMTP_APP_PASSWORD
    );
  }

  public start(): void {
    if (!this.isConfigured()) {
      logger.info(
        "IMAP reply poller disabled (set SMTP_EMAIL, SMTP_APP_PASSWORD, and IMAP_ENABLED=true to enable free 2-way email)"
      );
      return;
    }

    const intervalMs = env.IMAP_POLL_INTERVAL_SECONDS * 1000;
    logger.info(
      {
        email: env.SMTP_EMAIL,
        host: env.IMAP_HOST,
        intervalSeconds: env.IMAP_POLL_INTERVAL_SECONDS,
      },
      "Starting free IMAP reply poller"
    );

    // Run once shortly after startup, then on interval
    setTimeout(() => void this.pollOnce(), 10_000).unref();
    this.timer = setInterval(() => void this.pollOnce(), intervalMs);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info("IMAP reply poller stopped");
    }
  }

  public async pollOnce(): Promise<number> {
    if (!this.isConfigured() || this.polling) return 0;
    this.polling = true;

    const client = new ImapFlow({
      host: env.IMAP_HOST,
      port: env.IMAP_PORT,
      secure: true,
      auth: {
        user: env.SMTP_EMAIL.trim(),
        pass: env.SMTP_APP_PASSWORD.replace(/\s+/g, ""),
      },
      logger: false,
    });

    let processed = 0;

    try {
      await client.connect();
      const lock = await client.getMailboxLock("INBOX");

      try {
        // Fetch unseen messages from the inbox
        for await (const msg of client.fetch(
          { seen: false },
          { uid: true, source: true }
        )) {
          if (!msg.source) continue;

          try {
            const parsed = await simpleParser(msg.source);
            const fromAddress = parsed.from?.value?.[0]?.address?.trim();
            if (!fromAddress) continue;

            // Ignore self-sent emails
            if (fromAddress.toLowerCase() === env.SMTP_EMAIL.trim().toLowerCase()) {
              continue;
            }

            const rawBody = parsed.text ?? "";
            const text = stripQuotedReply(rawBody);
            if (!text) continue;

            const result = await this.closingAgent.handleInboundMessage({
              channel: "EMAIL",
              fromAddress,
              subject: parsed.subject ?? undefined,
              text,
              providerMessageId: parsed.messageId ?? `imap-${msg.uid}`,
              inReplyTo:
                typeof parsed.inReplyTo === "string"
                  ? parsed.inReplyTo
                  : undefined,
            });

            // Only mark as read when it matched an actual lead in our DB
            // (leaves your personal non-sales emails untouched!)
            if (result.matchedLead) {
              await client.messageFlagsAdd({ uid: msg.uid }, ["\\Seen"], {
                uid: true,
              });
              processed++;
              logger.info(
                {
                  from: fromAddress,
                  leadId: result.leadId,
                  intent: result.intent,
                  duplicate: result.duplicate,
                },
                "Processed inbound lead email via free IMAP poller"
              );
            }
          } catch (msgErr) {
            logger.warn({ uid: msg.uid, err: msgErr }, "Error parsing IMAP message");
          }
        }
      } finally {
        lock.release();
      }

      await client.logout();
    } catch (err) {
      logger.error({ err }, "IMAP reply poll cycle failed");
      try {
        await client.logout();
      } catch {
        // ignore close error
      }
    } finally {
      this.polling = false;
    }

    return processed;
  }
}
