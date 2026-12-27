import { execFileSync } from "node:child_process";
import { db } from "@/db/client";
import {
  accessRequest,
  activity,
  authNonce,
  rateLimitWindow,
  session,
  walletIdentity,
} from "@/db/schema";
import { SESSION_ABSOLUTE_TTL_MS, buildSessionValues, resolveSession } from "@/lib/auth/session";
import { NONCE_GRACE_MS, RATE_LIMIT_GRACE_MS, sweepExpiredAuth } from "@/lib/auth/sweep";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

const NOW = new Date("2026-12-27T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const done = (deleted: number) => ({ deleted, complete: true });
let memberId: string;
let walletId: string;

async function addSession(values: Partial<typeof session.$inferInsert> = {}) {
  const row = { ...buildSessionValues(memberId, walletId, null, NOW), ...values };
  await db.insert(session).values(row);
  return row.id;
}
const nonces = (count: number, expiresAt: Date, prefix = "nonce") =>
  db.insert(authNonce).values(
    Array.from({ length: count }, (_, index) => ({
      nonce: `${prefix}${index}`,
      expiresAt,
      issuedToIp: "203.0.113.1",
    })),
  );

beforeEach(async () => {
  await resetDb();
  memberId = await addPerson("Sweep Member");
  const [wallet] = await db
    .insert(walletIdentity)
    .values({ memberId, address: `0x${"c".repeat(40)}` })
    .returning();
  walletId = wallet?.id ?? "";
});

describe("expired sign-in record cleanup", () => {
  it("deletes exactly the sessions sign-in already rejects", async () => {
    const live = await addSession({ expiresAt: new Date(NOW.getTime() + 1) });
    const idle = await addSession({ expiresAt: NOW });
    const tooOld = await addSession({
      createdAt: ago(SESSION_ABSOLUTE_TTL_MS),
      expiresAt: new Date(NOW.getTime() + 1),
    });
    for (const [id, valid] of [
      [live, true],
      [idle, false],
      [tooOld, false],
    ] as const)
      expect(Boolean(await resolveSession(id, NOW))).toBe(valid);
    expect((await sweepExpiredAuth({ now: NOW })).sessions).toEqual(done(2));
    expect((await db.select().from(session)).map((row) => row.id)).toEqual([live]);
  });

  it("keeps nonces and rate-limit windows until their grace period ends", async () => {
    await nonces(1, ago(NONCE_GRACE_MS - 1), "recent");
    await nonces(1, ago(NONCE_GRACE_MS), "old");
    const window = (subject: string, expiresAt: Date) =>
      db
        .insert(rateLimitWindow)
        .values({ route: "auth:nonce", subject, windowStart: expiresAt, expiresAt });
    await window("recent", ago(RATE_LIMIT_GRACE_MS - 1));
    await window("old", ago(RATE_LIMIT_GRACE_MS));
    expect(await sweepExpiredAuth({ now: NOW })).toEqual({
      sessions: done(0),
      nonces: done(1),
      rateLimits: done(1),
    });
    expect((await db.select().from(authNonce)).map((row) => row.nonce)).toEqual(["recent0"]);
    expect((await db.select().from(rateLimitWindow)).map((row) => row.subject)).toEqual(["recent"]);
    // Repeating it changes nothing.
    expect((await sweepExpiredAuth({ now: NOW })).nonces).toEqual(done(0));
  });

  it("touches no other table, however old its rows are", async () => {
    const old = new Date("2020-01-01T00:00:00Z");
    for (const [index, status] of (["pending", "approved", "denied"] as const).entries())
      await db.insert(accessRequest).values({
        address: `0x${String(index).repeat(40)}`,
        displayName: "Old",
        contact: "synthetic",
        message: "",
        status,
        createdAt: old,
      });
    await db
      .insert(activity)
      .values({ subjectType: "member", subjectId: memberId, verb: "test.old", occurredAt: old });
    await addSession({ createdAt: old, expiresAt: old });
    await nonces(1, old);
    const counts = async () => {
      const { rows } = await db.execute<{ name: string }>(
        sql`select tablename as name from pg_tables where schemaname = 'public'`,
      );
      const result: Record<string, number> = {};
      for (const { name } of rows)
        result[name] = Number(
          (await db.execute(sql.raw(`select count(*) as n from "${name}"`))).rows[0]?.n,
        );
      return result;
    };
    const before = await counts();
    await sweepExpiredAuth({ now: NOW });
    expect(await counts()).toEqual({ ...before, session: 0, auth_nonce: 0 });
  });

  it("works in bounded batches and says when more remains", async () => {
    await nonces(25, ago(NONCE_GRACE_MS));
    const limited = await sweepExpiredAuth({ now: NOW, batchSize: 5, maxBatches: 3 });
    expect(limited.nonces).toEqual({ deleted: 15, complete: false });
    expect((await sweepExpiredAuth({ now: NOW, batchSize: 5 })).nonces).toEqual(done(10));
  });

  it("skips a locked row instead of waiting, and overlapping runs both finish", async () => {
    await nonces(20, ago(NONCE_GRACE_MS));
    await db.transaction(async (tx) => {
      await tx.select().from(authNonce).where(eq(authNonce.nonce, "nonce3")).for("update");
      const runs = await Promise.all(
        [1, 2].map(() => sweepExpiredAuth({ now: NOW, batchSize: 4 })),
      );
      expect(runs.reduce((total, run) => total + run.nonces.deleted, 0)).toBe(19);
    });
    expect((await sweepExpiredAuth({ now: NOW })).nonces).toEqual(done(1));
  });

  it("runs as a command that prints only counts and exits", async () => {
    await nonces(2, new Date("2020-01-01T00:00:00Z"));
    const output = execFileSync("node_modules/.bin/tsx", ["scripts/cron/sweep-auth.ts"], {
      env: process.env,
      encoding: "utf8",
      timeout: 20_000,
    });
    expect(JSON.parse(output)).toEqual({
      job: "sweep-auth",
      sessions: done(0),
      nonces: done(2),
      rateLimits: done(0),
    });
  }, 30_000);
});
