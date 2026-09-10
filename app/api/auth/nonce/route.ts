import { db } from "@/db/client";
import { authNonce } from "@/db/schema";
import { getClientIp } from "@/lib/http/client-ip";
import { generateSiweNonce } from "viem/siwe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NONCE_TTL_MS = 10 * 60 * 1000;

export async function GET(request: Request): Promise<Response> {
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
