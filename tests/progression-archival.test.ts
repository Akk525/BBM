import { db } from "@/db/client";
import {
  activity,
  authNonce,
  member,
  memberLifecycleTransition,
  session,
  teamMembership,
  teamMembershipPeriod,
  walletIdentity,
} from "@/db/schema";
import { SESSION_IDLE_TTL_MS, resolveSession } from "@/lib/auth/session";
import { createVerifyHandler } from "@/lib/auth/verify";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  ADMINISTRATOR_SET_LOCK,
  archiveMember,
  lockAdministratorSet,
} from "@/lib/progression/archival";
import { recordLifecycleTransition } from "@/lib/progression/lifecycle";
import { getAccessReview } from "@/lib/progression/read";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import * as audit from "@/lib/workspace/audit";
import { WorkspaceAccessError, saveTeam } from "@/lib/workspace/service";
import { and, eq, isNull, sql } from "drizzle-orm";
import { Pool } from "pg";
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

const account = privateKeyToAccount(`0x${"b".repeat(64)}`);

async function giveWalletAndSession(memberId: string) {
  const [wallet] = await db
    .insert(walletIdentity)
    .values({ memberId, address: account.address.toLowerCase() })
    .returning();
  const now = new Date();
  await db.insert(session).values({
    id: "c".repeat(64),
    memberId,
    walletIdentityId: wallet?.id ?? "",
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
  });
  return wallet;
}

async function activeAdministrators() {
  return db
    .select()
    .from(member)
    .where(and(eq(member.orgPermission, "administrator"), isNull(member.archivedAt)));
}

describe("Slice 05 account archival", () => {
  let admin: string;
  let target: string;
  beforeEach(async () => {
    await resetDb();
    vi.restoreAllMocks();
    admin = await addPerson("Admin", "administrator");
    target = await addPerson("Target");
  });

  it("revokes sessions transactionally, blocks wallet sign-in and preserves identity and history", async () => {
    const wallet = await giveWalletAndSession(target);
    const teamId = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    await setTeamAccess(admin, target, teamId, "member");
    await recordLifecycleTransition(admin, {
      memberId: target,
      stage: "alumni",
      effectivePrecision: "semester",
      effectiveYear: "2026",
      effectiveSeason: "spring",
    });
    expect(await resolveSession("c".repeat(64))).not.toBeNull();

    await archiveMember(admin, target);

    expect(await db.select().from(session)).toEqual([]);
    expect(await resolveSession("c".repeat(64))).toBeNull();
    const now = new Date();
    await db.insert(authNonce).values({
      nonce: "archivedSliceFiveNonce",
      createdAt: now,
      expiresAt: new Date(now.getTime() + 600_000),
      issuedToIp: "203.0.113.5",
    });
    const handler = createVerifyHandler({
      now: () => now,
      verifySignature: async () => true,
      cookieStore: { set: vi.fn() } as never,
    });
    const response = await handler(
      new Request("https://bum.example.com/api/auth/verify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "bum.example.com",
          origin: "https://bum.example.com",
          "x-forwarded-for": "203.0.113.5",
        },
        body: JSON.stringify({
          message: createSiweMessage({
            address: account.address,
            chainId: 1,
            domain: "bum.example.com",
            uri: "https://bum.example.com",
            version: "1",
            nonce: "archivedSliceFiveNonce",
            issuedAt: now,
            expirationTime: new Date(now.getTime() + 600_000),
          }),
          signature: `0x${"ab".repeat(65)}`,
        }),
      }),
    );
    expect(response.status).toBe(403);
    expect(await db.select().from(session)).toEqual([]);
    // Identity, wallet, live memberships, history and lifecycle are untouched.
    expect(await db.select().from(walletIdentity)).toEqual([wallet]);
    expect(await db.select().from(teamMembership)).toHaveLength(1);
    expect((await db.select().from(teamMembershipPeriod))[0]?.endState).toBe("ongoing");
    expect(await db.select().from(memberLifecycleTransition)).toHaveLength(1);
    const [entry] = await db.select().from(activity).where(eq(activity.verb, "account.archived"));
    expect(entry?.payload.changes).toEqual({
      archived: { previous: "false", next: "true" },
      sessionsRevoked: { previous: null, next: "1" },
    });
  });

  it("rolls archival and session revocation back together when the audit fails", async () => {
    await giveWalletAndSession(target);
    vi.spyOn(audit, "recordWorkspaceActivity").mockRejectedValueOnce(new Error("audit down"));
    await expect(archiveMember(admin, target)).rejects.toThrow("audit down");
    expect(await db.select().from(session)).toHaveLength(1);
    expect(
      (await db.select().from(member).where(eq(member.personId, target)))[0]?.archivedAt,
    ).toBeNull();
  });

  it("is administrator-only and refuses to archive the last active administrator", async () => {
    const leader = await addPerson("Leader", "leadership");
    await expect(archiveMember(leader, target)).rejects.toBeInstanceOf(WorkspaceAccessError);
    await expect(archiveMember(admin, admin)).rejects.toThrow(/at least one active administrator/);
    await archiveMember(admin, target);
    await expect(archiveMember(admin, target)).rejects.toThrow(/already archived/);
  });

  it("serializes concurrent archival of the final two administrators", async () => {
    const second = await addPerson("Second admin", "administrator");
    const pool = new Pool({
      connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
    });
    const holder = await pool.connect();
    try {
      await holder.query("begin");
      await holder.query("select pg_advisory_xact_lock($1::bigint)", [
        ADMINISTRATOR_SET_LOCK.toString(),
      ]);
      const attempts = Promise.allSettled([
        archiveMember(admin, second),
        archiveMember(second, admin),
      ]);
      // Both archivals are queued on the shared administrator-set lock before either proceeds.
      await expect
        .poll(async () =>
          Number(
            (
              await pool.query(
                "select count(*) as n from pg_locks where locktype='advisory' and not granted",
              )
            ).rows[0].n,
          ),
        )
        .toBe(2);
      await holder.query("commit");
      const results = await attempts;
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(await activeAdministrators()).toHaveLength(1);
    } finally {
      await holder.query("rollback").catch(() => {});
      holder.release();
      await pool.end();
    }
  });

  it("serializes archival with a simulated demotion that uses the shared helper", async () => {
    const second = await addPerson("Second admin", "administrator");
    const demote = (adminId: string) =>
      db.transaction(async (tx) => {
        await lockAdministratorSet(tx);
        const [others] = await tx
          .execute<{ n: number }>(
            sql`select count(*)::int as n from member where org_permission='administrator' and archived_at is null and person_id <> ${adminId}`,
          )
          .then((result) => result.rows);
        if (!others?.n) throw new Error("Keep at least one active administrator.");
        await tx
          .update(member)
          .set({ orgPermission: "member" })
          .where(eq(member.personId, adminId));
      });
    for (let i = 0; i < 10; i++) {
      await db
        .update(member)
        .set({ orgPermission: "administrator", archivedAt: null })
        .where(eq(member.personId, admin));
      await db
        .update(member)
        .set({ orgPermission: "administrator", archivedAt: null })
        .where(eq(member.personId, second));
      await Promise.allSettled([archiveMember(second, admin), demote(second)]);
      expect(await activeAdministrators()).toHaveLength(1);
    }
  });

  it("lists unarchived inactive or alumni accounts for administrators only", async () => {
    const alumnus = await addPerson("Alumnus");
    const archivedAlumnus = await addPerson("Archived alumnus");
    for (const memberId of [alumnus, archivedAlumnus, target])
      await recordLifecycleTransition(admin, {
        memberId,
        stage: memberId === target ? "active" : "alumni",
        effectivePrecision: "semester",
        effectiveYear: "2026",
        effectiveSeason: "spring",
      });
    await archiveMember(admin, archivedAlumnus);
    const review = await getAccessReview(admin);
    expect(review.map((row) => [row.displayName, row.stage])).toEqual([["Alumnus", "alumni"]]);
    await expect(getAccessReview(target)).rejects.toBeInstanceOf(WorkspaceAccessError);
    // The lifecycle stage itself never changed access.
    expect(
      (await db.select().from(member).where(eq(member.personId, alumnus)))[0]?.archivedAt,
    ).toBeNull();
  });
});
