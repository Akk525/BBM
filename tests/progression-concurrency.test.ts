import { db } from "@/db/client";
import { positionAppointment, teamMembership, teamMembershipPeriod } from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { archiveMember } from "@/lib/progression/archival";
import { correctPeriod, recordMembershipPeriod } from "@/lib/progression/history";
import { createPosition, recordAppointment } from "@/lib/progression/positions";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { saveProject, saveTeam, setProjectMember } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { Pool, type PoolClient } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson, assertHistoryMatchesLive } from "./helpers/progression";

/**
 * Queued contention: a separate connection holds the contended row lock until every competing
 * command is waiting on a lock, then releases it. Deadlocks (40P01) fail the test.
 */
let pool: Pool;
let holder: PoolClient;
let admin: string;
let teamId: string;

async function hold(query: string, params: unknown[]) {
  await holder.query("begin");
  await holder.query(query, params);
}
async function release(expectedWaiters: number) {
  // Poll from a separate autocommit connection: pg_stat_activity is snapshotted once per
  // transaction, so reading it inside the holder's open transaction would never refresh.
  await expect
    .poll(
      async () =>
        Number(
          (
            await pool.query(
              "select count(*) as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
            )
          ).rows[0].n,
        ),
      { timeout: 5000 },
    )
    .toBeGreaterThanOrEqual(expectedWaiters);
  await holder.query("commit");
}
function noDeadlock(results: PromiseSettledResult<unknown>[]) {
  for (const result of results)
    if (result.status === "rejected")
      expect(String((result.reason as { code?: string }).code)).not.toBe("40P01");
}

beforeEach(async () => {
  await resetDb();
  pool = new Pool({ connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL) });
  holder = await pool.connect();
  admin = await addPerson("Admin", "administrator");
  teamId = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
});
afterEach(async () => {
  await holder.query("rollback").catch(() => {});
  holder.release();
  await pool.end();
});

describe("Slice 05 contention", { timeout: 20000 }, () => {
  it("two appointments race for the last seat: exactly one wins", async () => {
    const a = await addPerson("A");
    const b = await addPerson("B");
    const positionId = await createPosition(admin, { title: "President", seatLimit: "1" });
    await hold("select id from position where id = $1 for update", [positionId]);
    const ongoing = { positionId, startPrecision: "unknown", endState: "ongoing" };
    const results = Promise.allSettled([
      recordAppointment(admin, { ...ongoing, memberId: a }),
      recordAppointment(admin, { ...ongoing, memberId: b }),
    ]);
    await release(2);
    const settled = await results;
    noDeadlock(settled);
    expect(settled.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await db.select().from(positionAppointment)).toHaveLength(1);
  });

  it("overlapping manual periods for the same member and vertical: exactly one wins", async () => {
    const target = await addPerson("Target");
    await hold("select person_id from member where person_id = $1 for update", [target]);
    const period = (start: string, end: string) =>
      recordMembershipPeriod(admin, {
        scope: "team",
        scopeId: teamId,
        memberId: target,
        startPrecision: "day",
        startDate: start,
        endState: "ended",
        endPrecision: "day",
        endDate: end,
      });
    const results = Promise.allSettled([
      period("2024-01-01", "2024-06-01"),
      period("2024-03-01", "2024-09-01"),
    ]);
    await release(2);
    const settled = await results;
    noDeadlock(settled);
    expect(settled.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  });

  it("a live role change and a manual start correction on the same period serialize", async () => {
    const target = await addPerson("Target");
    await db.insert(teamMembership).values({ memberId: target, teamId, role: "member" });
    await setTeamAccess(admin, target, teamId, "lead"); // self-healed period with an unknown start
    const [period] = await db
      .select()
      .from(teamMembershipPeriod)
      .where(eq(teamMembershipPeriod.memberId, target));
    await hold("select person_id from member where person_id = $1 for update", [target]);
    const results = Promise.allSettled([
      setTeamAccess(admin, target, teamId, "member"),
      correctPeriod(admin, {
        scope: "team",
        kind: "period",
        id: period?.id,
        startPrecision: "semester",
        startYear: "2024",
        startSeason: "fall",
      }),
    ]);
    await release(2);
    const settled = await results;
    noDeadlock(settled);
    expect(settled.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    await assertHistoryMatchesLive();
    const [after] = await db
      .select()
      .from(teamMembershipPeriod)
      .where(eq(teamMembershipPeriod.id, period?.id ?? ""));
    expect([after?.startPrecision, after?.endState]).toEqual(["semester", "ongoing"]);
  });

  it("a project removal and a manual project period on the same project serialize without deadlock", async () => {
    const target = await addPerson("Target");
    const projectId = await saveProject(admin, {
      name: "P",
      description: "",
      teamId,
      type: "research",
      status: "active",
      dueDate: "",
    });
    await setProjectMember(admin, projectId, target, "contributor");
    await hold("select id from project where id = $1 for update", [projectId]);
    const results = Promise.allSettled([
      setProjectMember(admin, projectId, target, "none"),
      recordMembershipPeriod(admin, {
        scope: "project",
        scopeId: projectId,
        memberId: target,
        role: "viewer",
        startPrecision: "semester",
        startYear: "2024",
        startSeason: "fall",
        endState: "ended",
        endPrecision: "semester",
        endYear: "2025",
        endSeason: "spring",
      }),
    ]);
    await release(2);
    const settled = await results;
    noDeadlock(settled);
    expect(settled.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    await assertHistoryMatchesLive();
  });

  it("archival and a project membership change for the same member never deadlock", async () => {
    const target = await addPerson("Target");
    const projectId = await saveProject(admin, {
      name: "P",
      description: "",
      teamId,
      type: "research",
      status: "active",
      dueDate: "",
    });
    for (let i = 0; i < 5; i++) {
      await holder.query("begin");
      await holder.query("update member set archived_at = null where person_id = $1", [target]);
      await holder.query("select person_id from member where person_id = $1 for update", [target]);
      const results = Promise.allSettled([
        archiveMember(admin, target),
        setProjectMember(admin, projectId, target, i % 2 ? "viewer" : "none"),
      ]);
      await release(2);
      noDeadlock(await results);
    }
    await assertHistoryMatchesLive();
  });
});
