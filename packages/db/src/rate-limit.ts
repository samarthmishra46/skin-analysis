import { RateLimit } from "./models";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** When the current window resets. */
  resetAt: Date;
}

/**
 * Fixed-window rate limiter backed by MongoDB (replaces Redis). One atomic upsert per call;
 * expired windows are removed by the TTL index on `expiresAt`.
 *
 * Call `connectDb()` before using this.
 *
 * @example hitRateLimit(`scan:ip:${ipHash}`, 5, 3600) // 5 scans per hour
 */
export async function hitRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  const windowMs = windowSeconds * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const resetAt = new Date(windowStart + windowMs);

  const doc = await RateLimit.findOneAndUpdate(
    { key: `${key}:${windowStart}` },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: resetAt } },
    { upsert: true, returnDocument: "after", lean: true },
  );

  const count = doc?.count ?? 1;
  return { allowed: count <= limit, remaining: Math.max(0, limit - count), resetAt };
}
