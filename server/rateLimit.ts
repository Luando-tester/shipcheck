/**
 * Best-effort per-IP rate limit for the public /api/assess endpoint.
 * Serverless instances do not share memory, so this is a quota guardrail
 * against a single client hammering one warm instance — not a hard cap.
 * Limit is generous (10 assessments/minute/IP) so judges testing several
 * samples in a row are never blocked in normal use.
 */
export const RATE_LIMIT_MAX = 10;
export const RATE_LIMIT_WINDOW_MS = 60_000;

const hits = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  now: number = Date.now(),
  max: number = RATE_LIMIT_MAX,
  windowMs: number = RATE_LIMIT_WINDOW_MS,
): { allowed: boolean; retryAfterSeconds: number } {
  const cutoff = now - windowMs;
  const recent = (hits.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= max) {
    const oldest = recent[0] ?? now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }
  recent.push(now);
  hits.set(key, recent);
  // Opportunistic cleanup so the map cannot grow unbounded on a warm instance.
  if (hits.size > 1000) {
    for (const [k, v] of hits) {
      if (v.every((t) => t <= cutoff)) hits.delete(k);
    }
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function clientKeyFromHeaders(
  headers: Record<string, string | string[] | undefined> | undefined,
): string {
  const forwarded = headers?.["x-forwarded-for"];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const ip = first?.split(",")[0]?.trim();
  return ip || "unknown";
}
