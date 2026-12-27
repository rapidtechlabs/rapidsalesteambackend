import dotenv from "dotenv";
import path from "path";
import { z } from "zod";

// Load root .env first (for monorepo dev), then backend-local .env if present
dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

const InboxConfigSchema = z.object({
  id: z.string().min(1),
  fromName: z.string().min(1),
  email: z.string().email(),
  domain: z.string().min(1),
  dailyCap: z.number().int().min(1).max(30).default(30),
  smtpHost: z.string().optional(),
  smtpPort: z.number().int().positive().optional(),
  secure: z.boolean().optional(),
  user: z.string().optional(),
  pass: z.string().optional(),
  replyTo: z.string().email().optional(),
});

export type InboxConfig = z.infer<typeof InboxConfigSchema>;

const booleanFromEnv = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined || val === "") return defaultValue;
      return ["true", "1", "yes"].includes(val.toLowerCase());
    });

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  APP_BASE_URL: z.string().url().default("http://localhost:4000"),
  FRONTEND_ORIGIN: z.string().default("http://localhost:3000"),
  ADMIN_API_KEY: z.string().default(""),

  MODE: z.enum(["AUTOPILOT", "APPROVAL"]).default("APPROVAL"),

  COMPANY_NAME: z.string().default("RapidTech Labs"),
  COMPANY_DOMAIN: z.string().default("rapidtechlabs.in"),
  COMPANY_LEGAL_ADDRESS: z.string().default("RapidTech Labs, Pune, Maharashtra, India"),
  FOUNDER_NAME: z.string().default("Founder"),
  BOOKING_URL: z.string().url().default("https://cal.com/rapidtechlabs/discovery-call"),
  UNSUBSCRIBE_BASE_URL: z
    .string()
    .url()
    .default("http://localhost:4000/api/v1/compliance/unsubscribe"),

  DATABASE_URL: z
    .string()
    .min(1)
    .default("mysql://rapidtech:change_me_strong_password@localhost:3306/rapidtech_sales"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),

  // Lead Discovery APIs
  APOLLO_API_KEY: z.string().default(""),
  APOLLO_BASE_URL: z.string().url().default("https://api.apollo.io/v1"),
  GOOGLE_PLACES_API_KEY: z.string().default(""),
  GOOGLE_PLACES_BASE_URL: z.string().url().default("https://places.googleapis.com/v1"),
  DISCOVERY_MAX_PER_CAMPAIGN: z.coerce.number().int().min(1).max(1000).default(200),
  DISCOVERY_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),

  // Authorized Email Verification Services (optional — DNS MX + syntax check runs free without keys)
  ZEROBOUNCE_API_KEY: z.string().default(""),
  HUNTER_API_KEY: z.string().default(""),

  GEMINI_API_KEY: z.string().default(""),
  GEMINI_MODEL_RESEARCH: z.string().default("gemini-2.5-flash"),
  GEMINI_MODEL_CLOSER: z.string().default("gemini-2.5-pro"),
  GEMINI_EMBEDDING_MODEL: z.string().default("text-embedding-004"),

  JINA_READER_API_KEY: z.string().default(""),
  SCRAPE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(12000),

  EMAIL_PROVIDER: z.enum(["SMTP", "RESEND"]).default("SMTP"),
  RESEND_API_KEY: z.string().default(""),
  EMAIL_DAILY_CAP_PER_INBOX: z.coerce.number().int().min(1).max(30).default(30),

  // Simple free single-inbox setup using your email + App Password (Gmail/Zoho/Outlook)
  SMTP_EMAIL: z.string().default(""),
  SMTP_APP_PASSWORD: z.string().default(""),
  SMTP_FROM_NAME: z.string().default("RapidTech Labs"),
  SMTP_HOST: z.string().default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: booleanFromEnv(true),

  // Free IMAP reply poller (uses the same App Password — no paid inbound webhook needed!)
  IMAP_ENABLED: booleanFromEnv(true),
  IMAP_HOST: z.string().default("imap.gmail.com"),
  IMAP_PORT: z.coerce.number().int().positive().default(993),
  IMAP_POLL_INTERVAL_SECONDS: z.coerce.number().int().min(30).max(3600).default(120),

  // Optional JSON array for multiple rotating secondary-domain inboxes
  EMAIL_INBOXES_JSON: z.string().default("[]"),
  EMAIL_WEBHOOK_SECRET: z.string().default(""),

  WHATSAPP_API_VERSION: z.string().default("v21.0"),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(""),
  WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().default(""),
  WHATSAPP_ACCESS_TOKEN: z.string().default(""),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().default(""),
  WHATSAPP_APP_SECRET: z.string().default(""),
  WHATSAPP_DAILY_CAP: z.coerce.number().int().min(1).max(10000).default(100),

  OWNER_TELEGRAM_BOT_TOKEN: z.string().default(""),
  OWNER_TELEGRAM_CHAT_ID: z.string().default(""),
  OWNER_WHATSAPP_NUMBER: z.string().default(""),

  BUSINESS_HOUR_START: z.coerce.number().int().min(0).max(23).default(9),
  BUSINESS_HOUR_END: z.coerce.number().int().min(1).max(24).default(17),
  FOLLOWUP_DELAY_STEP_1_DAYS: z.coerce.number().int().min(1).max(30).default(3),
  FOLLOWUP_DELAY_STEP_2_DAYS: z.coerce.number().int().min(2).max(60).default(7),
  ALLOW_WEEKEND_SENDING: booleanFromEnv(false),

  COMPLIANCE_ENFORCE_GDPR: booleanFromEnv(true),
  COMPLIANCE_ENFORCE_CAN_SPAM: booleanFromEnv(true),
  COMPLIANCE_ENFORCE_META_OPT_OUT: booleanFromEnv(true),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

let parsedInboxes: InboxConfig[] = [];
try {
  const raw = JSON.parse(parsed.data.EMAIL_INBOXES_JSON);
  parsedInboxes = z.array(InboxConfigSchema).parse(raw);
} catch (err) {
  console.error("Invalid EMAIL_INBOXES_JSON:", err);
  process.exit(1);
}

// Auto-register the simple SMTP_EMAIL + SMTP_APP_PASSWORD inbox when configured
if (parsed.data.SMTP_EMAIL && parsed.data.SMTP_APP_PASSWORD) {
  const email = parsed.data.SMTP_EMAIL.trim().toLowerCase();
  const domain = email.split("@")[1] ?? "gmail.com";
  const alreadyPresent = parsedInboxes.some(
    (inbox) => inbox.email.toLowerCase() === email
  );
  if (!alreadyPresent) {
    parsedInboxes.unshift({
      id: "primary-smtp",
      fromName: parsed.data.SMTP_FROM_NAME,
      email,
      domain,
      dailyCap: Math.min(parsed.data.EMAIL_DAILY_CAP_PER_INBOX, 30),
      smtpHost: parsed.data.SMTP_HOST,
      smtpPort: parsed.data.SMTP_PORT,
      secure: parsed.data.SMTP_SECURE,
      user: email,
      pass: parsed.data.SMTP_APP_PASSWORD.replace(/\s+/g, ""),
      replyTo: email,
    });
  }
}

export const env = {
  ...parsed.data,
  EMAIL_INBOXES: parsedInboxes,
} as const;

export type AppMode = typeof env.MODE;
