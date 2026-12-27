import { isIPv6 } from "node:net";
import { db } from "@/db/client";
import { rateLimitWindow } from "@/db/schema";
import { UNKNOWN_CLIENT } from "@/lib/http/client-ip";
import { sql } from "drizzle-orm";

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const IP_RATE_LIMIT = 10;
export const ADDRESS_RATE_LIMIT = 5;
/** Shared by every client without a trusted address, so it allows for several people at once. */
export const UNKNOWN_CLIENT_RATE_LIMIT = 60;

const ETHEREUM_ADDRESS = /^0x[0-9a-f]{40}$/;

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
};

/**
 * One IPv6 customer normally controls a whole /64, so its addresses share a subject. An IPv4 address
 * written as IPv6 counts as the IPv4 address.
 */
export function normalizeRateLimitSubject(subject: string): string {
  const value = subject.trim().toLowerCase();
  if (!isIPv6(value)) return value;
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (mapped) return mapped;
  const [head = "", tail] = value.replace(/%.*$/, "").split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  // A dotted IPv4 ending fills two groups; only the first four groups are kept.
  const written = left.length + right.length + (value.includes(".") ? 1 : 0);
  const groups = [...left, ...Array(Math.max(0, 8 - written)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":")}::/64`;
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
    (ETHEREUM_ADDRESS.test(normalizedSubject)
      ? ADDRESS_RATE_LIMIT
      : normalizedSubject === UNKNOWN_CLIENT
        ? UNKNOWN_CLIENT_RATE_LIMIT
        : IP_RATE_LIMIT);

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
