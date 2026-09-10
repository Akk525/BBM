import { db } from "@/db/client";
import { session } from "@/db/schema";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { withOriginCheck } from "@/lib/http/origin";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";

export const runtime = "nodejs";

export const POST = withOriginCheck(async () => {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (sessionId) await db.delete(session).where(eq(session.id, sessionId));
  cookieStore.delete(SESSION_COOKIE_NAME);
  return new Response(null, { status: 204 });
});
