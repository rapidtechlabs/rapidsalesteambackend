import { logger } from "../config/logger";

export interface RetryFetchOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
}

/**
 * Resilient fetch wrapper with AbortController timeout and exponential backoff
 * on transient network failures, 429 rate limits, and 5xx responses.
 */
export async function fetchWithRetry(
  url: string,
  options: RetryFetchOptions = {}
): Promise<Response> {
  const {
    timeoutMs = 15000,
    retries = 3,
    retryDelayMs = 800,
    ...fetchInit
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...fetchInit,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (
        (response.status === 429 || response.status >= 500) &&
        attempt < retries
      ) {
        const retryAfter = response.headers.get("retry-after");
        const delayMs = retryAfter
          ? Math.min(Number(retryAfter) * 1000 || retryDelayMs, 15000)
          : retryDelayMs * Math.pow(2, attempt);
        logger.warn(
          { url, status: response.status, attempt, delayMs },
          "Transient HTTP response; retrying"
        );
        await sleep(delayMs);
        continue;
      }

      return response;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries) {
        const delayMs = retryDelayMs * Math.pow(2, attempt);
        logger.warn({ url, attempt, delayMs, err }, "HTTP fetch failed; retrying");
        await sleep(delayMs);
        continue;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Request failed for ${url}`);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
