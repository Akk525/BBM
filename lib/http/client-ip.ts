import { isIP } from "node:net";
import { env } from "@/lib/env";

/** Every request whose address cannot be trusted shares this one rate-limit subject. */
export const UNKNOWN_CLIENT = "unknown";

/**
 * The client address, only when the configured proxy is known to have set it (ADR 0007).
 *
 *   - `railway`: Railway's edge sets X-Real-IP. X-Forwarded-For is never read, because a visitor
 *     can supply its first entries.
 *   - `none`: no header is trusted.
 *
 * A missing, repeated or malformed value is treated as unknown, never guessed from another header.
 */
export function getClientIp(headers: Pick<Headers, "get">): string {
  if (env.TRUSTED_PROXY !== "railway") return UNKNOWN_CLIENT;
  const address = headers.get("x-real-ip")?.trim().toLowerCase() ?? "";
  return isIP(address) ? address : UNKNOWN_CLIENT;
}
