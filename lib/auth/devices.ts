import { createHash } from "node:crypto";
import { db } from "@/db/client";
import { session } from "@/db/schema";
import { SESSION_ABSOLUTE_TTL_MS } from "@/lib/auth/constants";
import { and, desc, eq, gt } from "drizzle-orm";

/** A session id signs its holder in, so pages only ever see this one-way key for it. */
const deviceKey = (sessionId: string) =>
  createHash("sha256").update(`device:${sessionId}`).digest("hex").slice(0, 32);

const BROWSERS: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "an iPhone"],
  [/iPad/, "an iPad"],
  [/Android/, "an Android device"],
  [/Macintosh/, "a Mac"],
  [/Windows/, "a Windows computer"],
  [/Linux|X11/, "a Linux computer"],
];
/** A best guess from what the browser says about itself. It is a label, never a check. */
function describe(userAgent: string | null) {
  const find = (table: [RegExp, string][]) =>
    table.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  const browser = find(BROWSERS);
  const system = find(SYSTEMS);
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? (system ? `A browser on ${system}` : "An unknown device");
}

export type Device = { key: string; name: string; lastSeenAt: Date; current: boolean };

const live = (memberId: string, now: Date) =>
  and(
    eq(session.memberId, memberId),
    gt(session.expiresAt, now),
    gt(session.createdAt, new Date(now.getTime() - SESSION_ABSOLUTE_TTL_MS)),
  );

/** The member's live sign-ins, this one first. */
export async function listDevices(memberId: string, currentSessionId: string): Promise<Device[]> {
  const rows = await db
    .select({ id: session.id, userAgent: session.userAgent, lastSeenAt: session.lastSeenAt })
    .from(session)
    .where(live(memberId, new Date()))
    .orderBy(desc(session.lastSeenAt));
  return rows
    .map((row) => ({
      key: deviceKey(row.id),
      name: describe(row.userAgent),
      lastSeenAt: row.lastSeenAt,
      current: row.id === currentSessionId,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/** Ends one of the member's own sign-ins. False when the key is not one of theirs. */
export async function revokeDevice(memberId: string, key: string): Promise<boolean> {
  const rows = await db
    .select({ id: session.id })
    .from(session)
    .where(eq(session.memberId, memberId));
  const target = rows.find((row) => deviceKey(row.id) === key);
  if (!target) return false;
  await db.delete(session).where(and(eq(session.id, target.id), eq(session.memberId, memberId)));
  return true;
}
