import { db } from "@/db/client";
import { authNonce, member, session, walletIdentity } from "@/db/schema";
import { type CookieWriter, buildSessionValues, setSessionCookie } from "@/lib/auth/session";
import { setAuthStateCookie } from "@/lib/auth/state-cookie";
import { env } from "@/lib/env";
import { getClientIp } from "@/lib/http/client-ip";
import { withOriginCheck } from "@/lib/http/origin";
import { check } from "@/lib/ratelimit";
import { and, eq, gt, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { http, type Hex, createPublicClient } from "viem";
import { mainnet } from "viem/chains";
import { parseSiweMessage } from "viem/siwe";

const CLOCK_SKEW_MS = 60_000;
const canonical = new URL(env.APP_ORIGIN);
const publicClient = createPublicClient({ chain: mainnet, transport: http(env.MAINNET_RPC_URL) });

type FailureCode =
  | "bad_signature"
  | "nonce_unknown"
  | "nonce_expired"
  | "nonce_consumed"
  | "domain_mismatch"
  | "message_expired";

type VerifySignature = (parameters: {
  address: `0x${string}`;
  message: string;
  signature: Hex;
}) => Promise<boolean>;

function failure(code: FailureCode): Response {
  return Response.json({ code }, { status: 401, headers: { "Cache-Control": "no-store" } });
}

function rateLimited(): Response {
  return Response.json(
    { code: "rate_limited" },
    { status: 429, headers: { "Cache-Control": "no-store" } },
  );
}

export function createVerifyHandler(
  options: {
    now?: () => Date;
    verifySignature?: VerifySignature;
    cookieStore?: CookieWriter;
  } = {},
) {
  const verifySignature =
    options.verifySignature ?? ((parameters) => publicClient.verifySiweMessage(parameters));

  return withOriginCheck(async (request: Request) => {
    const now = options.now?.() ?? new Date();
    if (!(await check("auth:verify", getClientIp(request.headers), { now })).allowed) {
      return rateLimited();
    }

    let body: { message: string; signature: Hex };
    try {
      const candidate = (await request.json()) as Record<string, unknown>;
      if (
        typeof candidate.message !== "string" ||
        !/^0x[0-9a-fA-F]+$/.test(String(candidate.signature))
      ) {
        return failure("bad_signature");
      }
      body = { message: candidate.message, signature: candidate.signature as Hex };
    } catch {
      return failure("bad_signature");
    }

    let parsed: ReturnType<typeof parseSiweMessage>;
    try {
      parsed = parseSiweMessage(body.message);
    } catch {
      return failure("bad_signature");
    }
    let messageOrigin: string | null = null;
    try {
      if (parsed.uri) messageOrigin = new URL(parsed.uri).origin;
    } catch {
      // Report malformed URI through the domain-mismatch contract.
    }
    // Compare only with the configured origin. Host, X-Forwarded-* and request.url are not proof of
    // the address the person signed in at.
    if (
      parsed.domain !== canonical.host ||
      messageOrigin !== canonical.origin ||
      (parsed.scheme && `${parsed.scheme}:` !== canonical.protocol)
    ) {
      return failure("domain_mismatch");
    }
    if (parsed.version !== "1" || !Number.isSafeInteger(parsed.chainId) || !parsed.address) {
      return failure("bad_signature");
    }

    const address = parsed.address.toLowerCase() as `0x${string}`;
    if (!(await check("auth:verify", address, { now })).allowed) return rateLimited();
    if (!parsed.nonce) return failure("nonce_unknown");

    const [nonce] = await db.select().from(authNonce).where(eq(authNonce.nonce, parsed.nonce));
    if (!nonce) return failure("nonce_unknown");
    if (nonce.consumedAt) return failure("nonce_consumed");
    if (nonce.expiresAt <= now) return failure("nonce_expired");

    if (
      !parsed.issuedAt ||
      !parsed.expirationTime ||
      parsed.issuedAt.getTime() > now.getTime() + CLOCK_SKEW_MS ||
      parsed.expirationTime.getTime() < now.getTime() - CLOCK_SKEW_MS ||
      parsed.expirationTime <= parsed.issuedAt
    ) {
      return failure("message_expired");
    }

    let verified = false;
    try {
      verified = await verifySignature({
        address,
        message: body.message,
        signature: body.signature,
      });
    } catch {
      verified = false;
    }
    if (!verified) return failure("bad_signature");

    const result = await db.transaction(async (tx) => {
      const [consumed] = await tx
        .update(authNonce)
        .set({ consumedAt: now })
        .where(
          and(
            eq(authNonce.nonce, parsed.nonce as string),
            isNull(authNonce.consumedAt),
            gt(authNonce.expiresAt, now),
          ),
        )
        .returning({ nonce: authNonce.nonce });
      if (!consumed) return { status: "nonce_consumed" } as const;

      const [identity] = await tx
        .select({
          memberId: walletIdentity.memberId,
          walletIdentityId: walletIdentity.id,
          archivedAt: member.archivedAt,
        })
        .from(walletIdentity)
        .innerJoin(member, eq(member.personId, walletIdentity.memberId))
        .where(eq(walletIdentity.address, address));
      if (!identity) return { status: "no_member" } as const;
      if (identity.archivedAt) return { status: "archived" } as const;

      const values = buildSessionValues(
        identity.memberId,
        identity.walletIdentityId,
        request.headers.get("user-agent"),
        now,
      );
      const [created] = await tx.insert(session).values(values).returning();
      if (!created) throw new Error("Failed to create session");
      return { status: "authenticated", session: created } as const;
    });

    if (result.status === "nonce_consumed") return failure("nonce_consumed");
    const cookieStore = options.cookieStore ?? (await cookies());
    if (result.status === "no_member") {
      await setAuthStateCookie(address, { cookieStore, now });
      return Response.json(
        { status: "no_member" },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (result.status === "archived") {
      return Response.json({ code: "access_removed" }, { status: 403 });
    }

    await setSessionCookie(result.session.id, result.session.expiresAt, cookieStore);
    return new Response(null, { status: 204 });
  });
}
