import { db } from "@/db/client";
import { rateLimitWindow } from "@/db/schema";
import { sql } from "drizzle-orm";

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const IP_RATE_LIMIT = 10;
export const ADDRESS_RATE_LIMIT = 5;

const ETHEREUM_ADDRESS = /^0x[0-9a-f]{40}$/;

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
};

export function normalizeRateLimitSubject(subject: string): string {
  return subject.trim().toLowerCase();
}

export async function check(
  route: string,
  subject: string,
  options: { now?: Date; limit?: number } = {},
): Promise<RateLimitResult> {
  const normalizedSubject = normalizeRateLimitSubject(subject);
  const now = options.now ?? new Date();
  const windowStart = new Date(
    Math.floor(now.getTime() / RATE_LIMIT_WINDOW_MS) * RATE_LIMIT_WINDOW_MS,
  );
  const resetAt = new Date(windowStart.getTime() + RATE_LIMIT_WINDOW_MS);
  const limit =
    options.limit ??
    (ETHEREUM_ADDRESS.test(normalizedSubject) ? ADDRESS_RATE_LIMIT : IP_RATE_LIMIT);

  const [window] = await db
    .insert(rateLimitWindow)
    .values({ route, subject: normalizedSubject, windowStart, expiresAt: resetAt, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimitWindow.route, rateLimitWindow.subject],
      set: {
        count: sql<number>`CASE
          WHEN ${rateLimitWindow.windowStart} = ${windowStart}
          THEN ${rateLimitWindow.count} + 1
          ELSE 1
        END`,
        windowStart,
        expiresAt: resetAt,
      },
    })
    .returning({ count: rateLimitWindow.count });
  if (!window) throw new Error("Failed to update rate-limit window");

  return {
    allowed: window.count <= limit,
    limit,
    remaining: Math.max(0, limit - window.count),
    resetAt,
  };
}
