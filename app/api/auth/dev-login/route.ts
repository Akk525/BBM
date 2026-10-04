import { db } from "@/db/client";
import { member, walletIdentity } from "@/db/schema";
import { createSession } from "@/lib/auth/session";
import { withOriginCheck } from "@/lib/http/origin";
import { eq } from "drizzle-orm";

export const runtime = "nodejs";

export const POST = withOriginCheck(async (request) => {
  if (process.env.NODE_ENV !== "development") {
    return new Response(null, { status: 404 });
  }

  const [administrator] = await db
    .select({ memberId: member.personId, walletIdentityId: walletIdentity.id })
    .from(member)
    .innerJoin(walletIdentity, eq(walletIdentity.memberId, member.personId))
    .where(eq(member.orgPermission, "administrator"))
    .limit(1);

  if (!administrator) {
    return Response.json(
      { code: "dev_admin_missing", message: "Run pnpm db:seed before using local sign-in." },
      { status: 503 },
    );
  }

  await createSession(
    administrator.memberId,
    administrator.walletIdentityId,
    request.headers.get("user-agent"),
    { secureCookie: false },
  );
  return new Response(null, { status: 204 });
});
