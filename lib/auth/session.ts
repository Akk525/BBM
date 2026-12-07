import { randomBytes } from "node:crypto";
import { db } from "@/db/client";
import { member, session } from "@/db/schema";
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TTL_MS,
  SESSION_REFRESH_INTERVAL_MS,
} from "@/lib/auth/constants";
import { and, eq, lte } from "drizzle-orm";
import { cookies } from "next/headers";

export {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TTL_MS,
  SESSION_REFRESH_INTERVAL_MS,
} from "@/lib/auth/constants";

type CookieReader = Pick<Awaited<ReturnType<typeof cookies>>, "get">;
export type CookieWriter = Pick<Awaited<ReturnType<typeof cookies>>, "set">;

export type AuthenticatedSession = {
  id: string;
  memberId: string;
  walletIdentityId: string;
  createdAt: Date;
  expiresAt: Date;
  lastSeenAt: Date;
  userAgent: string | null;
};

export function buildSessionValues(
  memberId: string,
  walletIdentityId: string,
  userAgent: string | null,
  now = new Date(),
): typeof session.$inferInsert {
  return {
    id: randomBytes(32).toString("hex"),
    memberId,
    walletIdentityId,
    createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
    lastSeenAt: now,
    userAgent,
  };
}

export async function setSessionCookie(
  id: string,
  expiresAt: Date,
  cookieStore?: CookieWriter,
  options: { secure?: boolean } = {},
): Promise<void> {
  const store = cookieStore ?? (await cookies());
  store.set(SESSION_COOKIE_NAME, id, {
    httpOnly: true,
    secure: options.secure ?? true,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function createSession(
  memberId: string,
  walletIdentityId: string,
  userAgent: string | null,
  options: { cookieStore?: CookieWriter; now?: Date; secureCookie?: boolean } = {},
): Promise<AuthenticatedSession> {
  const now = options.now ?? new Date();
  const values = buildSessionValues(memberId, walletIdentityId, userAgent, now);
  const [created] = await db.insert(session).values(values).returning();
  if (!created) throw new Error("Failed to create session");

  await setSessionCookie(created.id, created.expiresAt, options.cookieStore, {
    secure: options.secureCookie,
  });

  return created;
}

export async function resolveSession(
  id: string,
  now = new Date(),
): Promise<AuthenticatedSession | null> {
  const [row] = await db
    .select({
      id: session.id,
      memberId: session.memberId,
      walletIdentityId: session.walletIdentityId,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      lastSeenAt: session.lastSeenAt,
      userAgent: session.userAgent,
      archivedAt: member.archivedAt,
    })
    .from(session)
    .innerJoin(member, eq(member.personId, session.memberId))
    .where(eq(session.id, id));

  if (!row) return null;
  if (row.archivedAt || row.expiresAt <= now) return null;
  if (row.createdAt.getTime() + SESSION_ABSOLUTE_TTL_MS <= now.getTime()) return null;

  if (row.lastSeenAt.getTime() + SESSION_REFRESH_INTERVAL_MS <= now.getTime()) {
    const expiresAt = new Date(now.getTime() + SESSION_IDLE_TTL_MS);
    const [renewed] = await db
      .update(session)
      .set({ lastSeenAt: now, expiresAt })
      .where(
        and(
          eq(session.id, id),
          lte(session.lastSeenAt, new Date(now.getTime() - SESSION_REFRESH_INTERVAL_MS)),
        ),
      )
      .returning();
    if (renewed) return renewed;
  }

  const { archivedAt: _archivedAt, ...authenticated } = row;
  return authenticated;
}

export async function getSession(
  options: { cookieStore?: CookieReader; now?: Date } = {},
): Promise<AuthenticatedSession | null> {
  const cookieStore = options.cookieStore ?? (await cookies());
  const id = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return id ? resolveSession(id, options.now) : null;
}

export async function revokeAllForMember(memberId: string): Promise<void> {
  await db.delete(session).where(eq(session.memberId, memberId));
}

/** Revokes every session for a member inside the caller's transaction (used by archival). */
export async function revokeAllForMemberTx(
  tx: Pick<typeof db, "delete">,
  memberId: string,
): Promise<number> {
  const removed = await tx
    .delete(session)
    .where(eq(session.memberId, memberId))
    .returning({ id: session.id });
  return removed.length;
}

export async function revokeForWalletIdentity(walletIdentityId: string): Promise<void> {
  await db.delete(session).where(eq(session.walletIdentityId, walletIdentityId));
}
