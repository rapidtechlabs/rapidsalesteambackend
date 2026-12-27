import { resolveMx } from "node:dns/promises";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { fetchWithRetry } from "../../utils/http";
import { normalizeEmail } from "../../utils/normalize";

export type VerificationStatus =
  | "VALID"
  | "INVALID"
  | "CATCH_ALL"
  | "DISPOSABLE"
  | "MX_ONLY"
  | "UNKNOWN";

export interface EmailVerificationResult {
  email: string;
  verified: boolean;
  status: VerificationStatus;
  provider: "ZEROBOUNCE" | "HUNTER" | "DNS_MX" | "SYNTAX";
  isRoleBased: boolean;
  isDisposable: boolean;
  hasMxRecord: boolean;
  reason?: string;
}

const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com",
  "tempmail.com",
  "10minutemail.com",
  "guerrillamail.com",
  "yopmail.com",
  "throwawaymail.com",
  "trashmail.com",
  "sharklasers.com",
  "fakeinbox.com",
  "maildrop.cc",
]);

const ROLE_PREFIXES = [
  "info",
  "contact",
  "hello",
  "sales",
  "admin",
  "support",
  "office",
  "team",
  "billing",
  "hr",
  "careers",
  "jobs",
  "press",
  "media",
  "marketing",
  "enquiries",
  "inquiries",
  "bookings",
  "appointments",
];

function isRoleBasedEmail(localPart: string): boolean {
  const lower = localPart.toLowerCase();
  return ROLE_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}.`));
}

/**
 * Authorized multi-layer email verification:
 * 1. RFC syntax + disposable domain + role-based detection (free, instant).
 * 2. DNS MX record verification to confirm the domain accepts mail (free).
 * 3. Authorized deliverability API check via ZeroBounce or Hunter.io when configured.
 */
export async function verifyEmailAddress(
  rawEmail: string
): Promise<EmailVerificationResult> {
  const email = normalizeEmail(rawEmail);
  if (!email) {
    return {
      email: rawEmail,
      verified: false,
      status: "INVALID",
      provider: "SYNTAX",
      isRoleBased: false,
      isDisposable: false,
      hasMxRecord: false,
      reason: "Invalid email syntax",
    };
  }

  const [localPart = "", domain = ""] = email.split("@");
  const isRoleBased = isRoleBasedEmail(localPart);
  const isDisposable = DISPOSABLE_DOMAINS.has(domain.toLowerCase());

  if (isDisposable) {
    return {
      email,
      verified: false,
      status: "DISPOSABLE",
      provider: "SYNTAX",
      isRoleBased,
      isDisposable: true,
      hasMxRecord: false,
      reason: "Disposable/temporary email domain blocked",
    };
  }

  // Layer 2: DNS MX lookup (free)
  let hasMxRecord = false;
  try {
    const mx = await resolveMx(domain);
    hasMxRecord = Array.isArray(mx) && mx.length > 0;
  } catch {
    hasMxRecord = false;
  }

  if (!hasMxRecord) {
    return {
      email,
      verified: false,
      status: "INVALID",
      provider: "DNS_MX",
      isRoleBased,
      isDisposable: false,
      hasMxRecord: false,
      reason: "Domain has no active MX records",
    };
  }

  // Layer 3A: ZeroBounce (authorized mailbox verification API)
  if (env.ZEROBOUNCE_API_KEY) {
    try {
      const url = `https://api.zerobounce.net/v2/validate?api_key=${encodeURIComponent(
        env.ZEROBOUNCE_API_KEY
      )}&email=${encodeURIComponent(email)}`;
      const res = await fetchWithRetry(url, {
        method: "GET",
        timeoutMs: 10_000,
        retries: 1,
      });

      if (res.ok) {
        const data = (await res.json()) as {
          status?: string;
          sub_status?: string;
        };
        const rawStatus = (data.status ?? "").toLowerCase();
        if (rawStatus === "valid") {
          return {
            email,
            verified: true,
            status: "VALID",
            provider: "ZEROBOUNCE",
            isRoleBased,
            isDisposable: false,
            hasMxRecord: true,
            reason: "Verified deliverable by ZeroBounce",
          };
        }
        if (rawStatus === "invalid" || rawStatus === "spamtrap" || rawStatus === "abuse") {
          return {
            email,
            verified: false,
            status: "INVALID",
            provider: "ZEROBOUNCE",
            isRoleBased,
            isDisposable: false,
            hasMxRecord: true,
            reason: `ZeroBounce: ${rawStatus}${data.sub_status ? ` (${data.sub_status})` : ""}`,
          };
        }
        if (rawStatus === "catch-all") {
          return {
            email,
            verified: false,
            status: "CATCH_ALL",
            provider: "ZEROBOUNCE",
            isRoleBased,
            isDisposable: false,
            hasMxRecord: true,
            reason: "Domain is catch-all (deliverability unconfirmed)",
          };
        }
      }
    } catch (err) {
      logger.warn({ email, err }, "ZeroBounce verification failed; falling back");
    }
  }

  // Layer 3B: Hunter.io Email Verifier (authorized API)
  if (env.HUNTER_API_KEY) {
    try {
      const url = `https://api.hunter.io/v2/email-verifier?email=${encodeURIComponent(
        email
      )}&api_key=${encodeURIComponent(env.HUNTER_API_KEY)}`;
      const res = await fetchWithRetry(url, {
        method: "GET",
        timeoutMs: 10_000,
        retries: 1,
      });

      if (res.ok) {
        const payload = (await res.json()) as {
          data?: { status?: string; result?: string; score?: number };
        };
        const result = (payload.data?.result ?? payload.data?.status ?? "").toLowerCase();
        if (result === "deliverable" || result === "valid") {
          return {
            email,
            verified: true,
            status: "VALID",
            provider: "HUNTER",
            isRoleBased,
            isDisposable: false,
            hasMxRecord: true,
            reason: `Verified deliverable by Hunter.io (score: ${payload.data?.score ?? "n/a"})`,
          };
        }
        if (result === "undeliverable" || result === "invalid") {
          return {
            email,
            verified: false,
            status: "INVALID",
            provider: "HUNTER",
            isRoleBased,
            isDisposable: false,
            hasMxRecord: true,
            reason: "Marked undeliverable by Hunter.io",
          };
        }
        if (result === "risky" || result === "accept_all") {
          return {
            email,
            verified: false,
            status: "CATCH_ALL",
            provider: "HUNTER",
            isRoleBased,
            isDisposable: false,
            hasMxRecord: true,
            reason: `Hunter.io status: ${result}`,
          };
        }
      }
    } catch (err) {
      logger.warn({ email, err }, "Hunter.io verification failed; falling back to MX");
    }
  }

  // Fallback when no paid verifier key is set: syntax + DNS MX passed
  return {
    email,
    verified: false,
    status: "MX_ONLY",
    provider: "DNS_MX",
    isRoleBased,
    isDisposable: false,
    hasMxRecord: true,
    reason: "Valid syntax and active MX records (configure ZeroBounce/Hunter for mailbox-level check)",
  };
}
