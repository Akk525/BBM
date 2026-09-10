import { SESSION_COOKIE_NAME, getSession, revokeAllForMember } from "@/lib/auth/session";
import { withOriginCheck } from "@/lib/http/origin";
import { cookies } from "next/headers";

export const runtime = "nodejs";

export const POST = withOriginCheck(async () => {
  const authenticated = await getSession();
  if (authenticated) await revokeAllForMember(authenticated.memberId);
  (await cookies()).delete(SESSION_COOKIE_NAME);
  return new Response(null, { status: 204 });
});
