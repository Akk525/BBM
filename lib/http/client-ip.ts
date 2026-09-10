/**
 * Resolve the client address from headers set by the deployment proxy.
 * The first forwarded address is the original client in a standard proxy chain.
 */
export function getClientIp(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedFor || headers.get("x-real-ip")?.trim() || "unknown";
}
