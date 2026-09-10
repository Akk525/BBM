import { db } from "@/db/client";
import { authNonce } from "@/db/schema";
import { getClientIp } from "@/lib/http/client-ip";
import { check } from "@/lib/ratelimit";
import { generateSiweNonce } from "viem/siwe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NONCE_TTL_MS = 10 * 60 * 1000;

export async function GET(request: Request): Promise<Response> {
  const rateLimit = await check("auth:nonce", getClientIp(request.headers));
  if (!rateLimit.allowed) {
    return Response.json(
      { code: "rate_limited" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(
            Math.max(1, Math.ceil((rateLimit.resetAt.getTime() - Date.now()) / 1000)),
          ),
        },
      },
    );
  }

  const nonce = generateSiweNonce();
  const now = new Date();

  await db.insert(authNonce).values({
    nonce,
    createdAt: now,
    expiresAt: new Date(now.getTime() + NONCE_TTL_MS),
    issuedToIp: getClientIp(request.headers),
  });

  return Response.json(
    { nonce },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
