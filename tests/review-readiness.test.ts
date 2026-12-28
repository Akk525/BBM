/**
 * Contention found or checked by the independent operational readiness review (2026-12-28). Every
 * race holds a lock until PostgreSQL shows all contenders waiting, so no result depends on timing.
 */
import { db } from "@/db/client";
import { accessRequest, activity, member, session, walletIdentity } from "@/db/schema";
import {
  approveAccessRequest,
  denyAccessRequest,
  submitAccessRequest,
} from "@/lib/auth/access-request";
import { bootstrapAdministrator } from "@/lib/auth/bootstrap";
import { buildSessionValues } from "@/lib/auth/session";
import { sweepExpiredAuth } from "@/lib/auth/sweep";
import { lockAdministratorSet } from "@/lib/authz/administrator-set";
import { setOrgPermission } from "@/lib/authz/org-permission";
import type { PolicyTransaction } from "@/lib/authz/policy";
import { archiveMember } from "@/lib/progression/archival";
import { check } from "@/lib/ratelimit";
import { and, eq, isNull, like, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

const ADDRESS = `0x${"a7".repeat(20)}`;
const apply = (displayName = "Applicant") =>
  submitAccessRequest(ADDRESS, {
    displayName,
    contact: "private-contact",
    message: "private-text",
  });
const settle = (work: Promise<unknown>) =>
  work.then(
    () => "ok",
    (error: Error & { code?: string }) => error.code ?? error.message,
  );

async function waiting(count: number) {
  await expect
    .poll(
      async () =>
        (
          await db.execute<{ n: number }>(
            sql`select count(*)::int as n from pg_stat_activity
                where datname = current_database() and wait_event_type = 'Lock'`,
          )
        ).rows[0]?.n,
      { timeout: 4_000, interval: 10 },
    )
    .toBe(count);
}
/** Starts each step only once the one before it is provably queued, then lets them all go. */
async function queued(
  hold: (tx: PolicyTransaction) => Promise<unknown>,
  steps: (() => Promise<unknown>)[],
  beforeRelease?: (tx: PolicyTransaction) => Promise<unknown>,
) {
  const running: Promise<string>[] = [];
  await db.transaction(async (tx) => {
    await hold(tx);
    for (const [index, step] of steps.entries()) {
      running.push(settle(step()));
      await waiting(index + 1);
    }
    await beforeRelease?.(tx);
  });
  return Promise.all(running);
}
const activeAdministrators = () =>
  db
    .select({ id: member.personId })
    .from(member)
    .where(and(eq(member.orgPermission, "administrator"), isNull(member.archivedAt)));
const requestRow = async () => (await db.select().from(accessRequest))[0];
const decisions = async () =>
  (await db.select().from(activity).where(like(activity.verb, "account.request_%"))).map(
    (row) => row.verb,
  );

beforeEach(async () => {
  await resetDb();
});

describe("access request decisions and resubmission", () => {
  it("keeps an approval when a resubmission was waiting behind it", async () => {
    const admin = await addPerson("Admin", "administrator");
    const id = await apply();
    const results = await queued(lockAdministratorSet, [
      () => approveAccessRequest(id, admin),
      () => apply("Changed Name"),
    ]);
    expect(results).toEqual(["ok", "already_member"]);
    expect(await requestRow()).toMatchObject({
      status: "approved",
      decidedBy: admin,
      displayName: "Applicant",
    });
    expect((await requestRow())?.decidedAt).not.toBeNull();
    expect(await db.select().from(walletIdentity)).toHaveLength(1);
    expect(await decisions()).toEqual(["account.request_approved"]);
    // The refused resubmission leaves no trace of having happened.
    expect(
      await db.select().from(activity).where(eq(activity.verb, "requested_access")),
    ).toHaveLength(1);
    // Nothing is left for an administrator to deny.
    expect(await settle(denyAccessRequest(id, admin))).toBe("not_pending");
  });

  it("keeps a first administrator's approval the same way", async () => {
    await apply();
    const results = await queued(lockAdministratorSet, [
      () => bootstrapAdministrator(ADDRESS),
      () => apply("Changed Name"),
    ]);
    expect(results).toEqual(["ok", "already_member"]);
    expect(await requestRow()).toMatchObject({ status: "approved", displayName: "Applicant" });
  });

  it("approves the newest details when the resubmission came first", async () => {
    const admin = await addPerson("Admin", "administrator");
    const id = await apply();
    const results = await queued(
      (tx) => tx.select().from(accessRequest).where(eq(accessRequest.id, id)).for("update"),
      [() => apply("Newer Name"), () => approveAccessRequest(id, admin)],
    );
    expect(results).toEqual(["ok", "ok"]);
    expect(await requestRow()).toMatchObject({ status: "approved", displayName: "Newer Name" });
    expect((await db.select().from(member)).map((row) => row.displayName).sort()).toEqual([
      "Admin",
      "Newer Name",
    ]);
  });

  it("still lets someone ask again after a denial, and keeps the denial in the audit", async () => {
    const admin = await addPerson("Admin", "administrator");
    const id = await apply();
    const results = await queued(lockAdministratorSet, [
      () => denyAccessRequest(id, admin),
      () => apply("Second try"),
    ]);
    expect(results).toEqual(["ok", "ok"]);
    expect(await requestRow()).toMatchObject({ status: "pending", displayName: "Second try" });
    expect(await decisions()).toEqual(["account.request_denied"]);
  });

  it("records one decision when two administrators disagree", async () => {
    const [first, second] = [
      await addPerson("One", "administrator"),
      await addPerson("Two", "administrator"),
    ];
    const id = await apply();
    const results = await queued(
      (tx) => tx.select().from(accessRequest).where(eq(accessRequest.id, id)).for("update"),
      [() => approveAccessRequest(id, first), () => denyAccessRequest(id, second)],
    );
    expect(results).toEqual(["ok", "not_pending"]);
    expect(await decisions()).toHaveLength(1);
  });

  it("rolls an approval back when the administrator is demoted before it commits", async () => {
    const admin = await addPerson("Admin", "administrator");
    const id = await apply();
    const results = await queued(
      lockAdministratorSet,
      [() => approveAccessRequest(id, admin)],
      (tx) => tx.update(member).set({ orgPermission: "member" }).where(eq(member.personId, admin)),
    );
    expect(results).toEqual(["forbidden"]);
    expect(await requestRow()).toMatchObject({ status: "pending", decidedBy: null });
    expect(await db.select().from(walletIdentity)).toEqual([]);
    expect(await decisions()).toEqual([]);
  });
});

describe("the last administrator under contention", () => {
  const change = (actor: string, target: string, permission = "member") =>
    setOrgPermission(actor, {
      memberId: target,
      permission,
      expected: "administrator",
      confirm: "on",
    });

  it.each([
    ["demote each other", (a: string, b: string) => [() => change(a, b), () => change(b, a)]],
    ["both step down", (a: string, b: string) => [() => change(a, a), () => change(b, b)]],
    [
      "demote and archive each other",
      (a: string, b: string) => [() => change(a, b), () => archiveMember(b, a)],
    ],
  ])("leaves exactly one when two administrators %s", async (_label, steps) => {
    const a = await addPerson("A", "administrator");
    const b = await addPerson("B", "administrator");
    const results = await queued(lockAdministratorSet, steps(a, b));
    expect(results.filter((result) => result === "ok")).toHaveLength(1);
    expect(await activeAdministrators()).toHaveLength(1);
  });
});

describe("sign-in limits and cleanup under load", () => {
  const now = new Date("2026-12-28T12:00:10Z");
  it.each([
    ["one address", "203.0.113.7", 50, 10],
    ["one wallet", `0x${"Ab".repeat(20)}`, 40, 5],
    ["unknown visitors together", "unknown", 120, 60],
  ])("allows the exact limit for %s", async (_label, subject, attempts, limit) => {
    const results = await Promise.all(
      Array.from({ length: attempts }, () => check("review", subject, { now })),
    );
    expect(results.filter((result) => result.allowed)).toHaveLength(limit);
  });

  it("leaves a session that is being renewed alone", async () => {
    const memberId = await addPerson("Member");
    const [wallet] = await db
      .insert(walletIdentity)
      .values({ memberId, address: ADDRESS })
      .returning();
    const row = {
      ...buildSessionValues(memberId, wallet?.id ?? "", null, now),
      expiresAt: new Date(now.getTime() - 1),
    };
    await db.insert(session).values(row);
    await db.transaction(async (tx) => {
      await tx
        .update(session)
        .set({ expiresAt: new Date(now.getTime() + 60_000) })
        .where(eq(session.id, row.id));
      expect((await sweepExpiredAuth({ now })).sessions).toEqual({ deleted: 0, complete: true });
    });
    expect(await db.select().from(session)).toHaveLength(1);
  });
});
