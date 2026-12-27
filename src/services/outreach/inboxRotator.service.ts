import { DateTime } from "luxon";
import { env, type InboxConfig } from "../../config/env";
import { logger } from "../../config/logger";
import { getRedisClient } from "../../config/redis";

const ROTATOR_CURSOR_KEY = "rapidtech:email_rotator:cursor";

function todayKeyUtc(): string {
  return DateTime.utc().toFormat("yyyy-LL-dd");
}

function inboxCapKey(inboxId: string, day: string): string {
  return `rapidtech:email_cap:${inboxId}:${day}`;
}

export interface ReservedInbox {
  inbox: InboxConfig;
  usedToday: number;
  dailyCap: number;
}

/**
 * Selects an eligible secondary-domain inbox with remaining daily capacity
 * (strictly capped at max 30 emails/day/inbox by default) using atomic Redis INCR.
 * If `preferredInboxId` is supplied (for Day 3 / Day 7 follow-ups), it is tried first
 * so the conversation thread stays on the same sender address.
 */
export async function reserveInboxSlot(
  preferredInboxId?: string
): Promise<ReservedInbox | null> {
  const inboxes = env.EMAIL_INBOXES;
  if (inboxes.length === 0) {
    logger.warn("No sending inboxes configured in EMAIL_INBOXES_JSON");
    return null;
  }

  const redis = getRedisClient();
  const day = todayKeyUtc();

  const tryReserve = async (inbox: InboxConfig): Promise<ReservedInbox | null> => {
    const effectiveCap = Math.min(inbox.dailyCap ?? env.EMAIL_DAILY_CAP_PER_INBOX, 30);
    const key = inboxCapKey(inbox.id, day);
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 60 * 60 * 48); // keep 48h for audit
    }
    if (count > effectiveCap) {
      // Roll back the overshoot increment so the counter stays accurate
      await redis.decr(key);
      return null;
    }
    return {
      inbox,
      usedToday: count,
      dailyCap: effectiveCap,
    };
  };

  // 1. Stick to the same inbox for follow-ups when possible
  if (preferredInboxId) {
    const preferred = inboxes.find((i) => i.id === preferredInboxId);
    if (preferred) {
      const slot = await tryReserve(preferred);
      if (slot) return slot;
    }
  }

  // 2. Round-robin rotation across all secondary-domain inboxes
  const cursor = await redis.incr(ROTATOR_CURSOR_KEY);
  for (let offset = 0; offset < inboxes.length; offset++) {
    const idx = (cursor + offset) % inboxes.length;
    const candidate = inboxes[idx];
    if (!candidate) continue;
    const slot = await tryReserve(candidate);
    if (slot) return slot;
  }

  logger.warn({ totalInboxes: inboxes.length }, "All sending inboxes reached daily cap");
  return null;
}

/**
 * Releases a previously reserved inbox slot if the transport fails before handoff.
 */
export async function releaseInboxSlot(inboxId: string): Promise<void> {
  const redis = getRedisClient();
  const key = inboxCapKey(inboxId, todayKeyUtc());
  const current = await redis.get(key);
  if (current && Number(current) > 0) {
    await redis.decr(key);
  }
}

export async function getInboxQuotaStatus(): Promise<
  Array<{ id: string; email: string; domain: string; usedToday: number; dailyCap: number }>
> {
  const redis = getRedisClient();
  const day = todayKeyUtc();
  const results = [];

  for (const inbox of env.EMAIL_INBOXES) {
    const raw = await redis.get(inboxCapKey(inbox.id, day));
    results.push({
      id: inbox.id,
      email: inbox.email,
      domain: inbox.domain,
      usedToday: raw ? Number(raw) : 0,
      dailyCap: Math.min(inbox.dailyCap ?? env.EMAIL_DAILY_CAP_PER_INBOX, 30),
    });
  }

  return results;
}
