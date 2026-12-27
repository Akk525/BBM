import { adminAction } from "@/app/admin/actions";
import { db } from "@/db/client";
import {
  accessRequest,
  activity,
  member,
  organization,
  session,
  team,
  teamMembership,
  walletIdentity,
  workspaceDocument,
  workspaceEvent,
} from "@/db/schema";
import { approveAccessRequest, denyAccessRequest } from "@/lib/auth/access-request";
import { SESSION_IDLE_TTL_MS } from "@/lib/auth/session";
import { ADMINISTRATOR_SET_LOCK } from "@/lib/authz/administrator-set";
import { setOrgPermission } from "@/lib/authz/org-permission";
import { type Principal, getRequestPrincipal } from "@/lib/authz/policy";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { createOrganization } from "@/lib/crm/service";
import { archiveMember } from "@/lib/progression/archival";
import { progressionAuditClass } from "@/lib/progression/audit";
import { recordLifecycleTransition } from "@/lib/progression/lifecycle";
import { createPosition, recordAppointment } from "@/lib/progression/positions";
import { getMemberProfile } from "@/lib/progression/read";
import * as audit from "@/lib/workspace/audit";
import { saveDocument, saveEvent, saveTeam } from "@/lib/workspace/service";
import { and, eq, isNull } from "drizzle-orm";
import type { Pool } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { rawPool, waitForLockWaiters } from "./acceptance/fixture";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

const mocks = vi.hoisted(() => ({ session: "", redirect: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (mocks.session ? { value: mocks.session } : undefined) }),
  headers: async () => new Headers({ host: "bum.example.com", origin: "https://bum.example.com" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: mocks.redirect,
}));

type Permission = Principal["orgPermission"];
const change = (memberId: string, expected: Permission, permission: Permission) => ({
  memberId,
  expected,
  permission,
  confirm: "on",
});
const permissionOf = async (id: string) =>
  (await db.select().from(member).where(eq(member.personId, id)))[0]?.orgPermission;
const administrators = () =>
  db
    .select()
    .from(member)
    .where(and(eq(member.orgPermission, "administrator"), isNull(member.archivedAt)));

async function signIn(memberId: string, digit: string) {
  const [wallet] = await db
    .insert(walletIdentity)
    .values({ memberId, address: `0x${digit.repeat(40)}` })
    .returning();
  const now = new Date();
  await db.insert(session).values({
    id: digit.repeat(64),
    memberId,
    walletIdentityId: wallet?.id ?? "",
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
  });
  return digit.repeat(64);
}

let admin: string;
let second: string;
let target: string;
beforeEach(async () => {
  await resetDb();
  vi.restoreAllMocks();
  mocks.session = "";
  mocks.redirect.mockReset();
  admin = await addPerson("Admin", "administrator");
  second = await addPerson("Second admin", "administrator");
  target = await addPerson("Target");
});

describe("organization permission changes", () => {
  it("moves between all three permissions and audits codes only", async () => {
    const path: Permission[] = ["member", "leadership", "administrator", "member"];
    for (let i = 1; i < path.length; i++)
      await setOrgPermission(
        admin,
        change(target, path[i - 1] as Permission, path[i] as Permission),
      );
    const rows = await db
      .select()
      .from(activity)
      .where(eq(activity.verb, "account.permission_changed"));
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toMatchObject({ actorId: admin, subjectType: "member", subjectId: target });
      expect(progressionAuditClass(row.subjectType, row.verb)).toBe("administrative");
      expect(row.payload).toMatchObject({ fields: ["orgPermission"] });
      expect(JSON.stringify(row.payload)).not.toContain("Target");
    }
  });

  it("is administrator-only and rejects archived, missing, unknown and unconfirmed input", async () => {
    const leader = await addPerson("Leader", "leadership");
    for (const actor of [leader, target])
      await expect(
        setOrgPermission(actor, change(target, "member", "administrator")),
      ).rejects.toThrow(/permission to change/);
    await expect(
      setOrgPermission(
        admin,
        change("00000000-0000-4000-8000-000000000099", "member", "leadership"),
      ),
    ).rejects.toThrow();
    await expect(
      setOrgPermission(admin, { ...change(target, "member", "leadership"), permission: "owner" }),
    ).rejects.toThrow();
    await expect(
      setOrgPermission(admin, { ...change(target, "member", "leadership"), confirm: undefined }),
    ).rejects.toThrow();
    await archiveMember(admin, target);
    await expect(setOrgPermission(admin, change(target, "member", "leadership"))).rejects.toThrow(
      /Archived accounts/,
    );
    await archiveMember(admin, second);
    await expect(setOrgPermission(second, change(leader, "leadership", "member"))).rejects.toThrow(
      /permission to change/,
    );
    expect(await permissionOf(target)).toBe("member");
  });

  it("rejects a stale decision and writes nothing for an unchanged value", async () => {
    await setOrgPermission(second, change(target, "member", "leadership"));
    await expect(
      setOrgPermission(admin, change(target, "member", "administrator")),
    ).rejects.toThrow(/has changed/);
    const before = await db.select().from(activity);
    await setOrgPermission(admin, change(target, "leadership", "leadership"));
    expect(await db.select().from(activity)).toHaveLength(before.length);
    expect(await permissionOf(target)).toBe("leadership");
  });

  it("keeps the last active administrator, counting only unarchived ones", async () => {
    await archiveMember(admin, second);
    for (const next of ["leadership", "member"] as const)
      await expect(setOrgPermission(admin, change(admin, "administrator", next))).rejects.toThrow(
        /at least one active administrator/,
      );
    await setOrgPermission(admin, change(target, "member", "administrator"));
    await setOrgPermission(admin, change(admin, "administrator", "member"));
    expect((await administrators()).map((row) => row.personId)).toEqual([target]);
  });

  it("preserves wallets, sessions, memberships, appointments and lifecycle", async () => {
    await signIn(target, "a");
    const teamId = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    await setTeamAccess(admin, target, teamId, "lead");
    const positionId = await createPosition(admin, { title: "Chair", teamId: "", seatLimit: "" });
    await recordAppointment(admin, {
      memberId: target,
      positionId,
      startPrecision: "semester",
      startYear: "2026",
      startSeason: "fall",
      endState: "ongoing",
    });
    await recordLifecycleTransition(admin, {
      memberId: target,
      stage: "active",
      effectivePrecision: "semester",
      effectiveYear: "2026",
      effectiveSeason: "fall",
    });
    const snapshot = async () => {
      const { account: _account, ...profile } = await getMemberProfile(admin, target);
      return {
        profile,
        wallets: await db.select().from(walletIdentity),
        sessions: await db.select().from(session),
        memberships: await db.select().from(teamMembership),
      };
    };
    const before = await snapshot();
    expect(before.profile.appointments).toHaveLength(1);
    await setOrgPermission(admin, change(target, "member", "administrator"));
    await setOrgPermission(admin, change(target, "administrator", "member"));
    expect(await snapshot()).toEqual(before);
  });

  it("rolls back with its audit", async () => {
    vi.spyOn(audit, "recordWorkspaceActivity").mockRejectedValueOnce(new Error("audit down"));
    await expect(
      setOrgPermission(admin, change(target, "member", "administrator")),
    ).rejects.toThrow("audit down");
    expect(await permissionOf(target)).toBe("member");
  });

  it("applies to an existing session from its next request, and self-demotion leaves Admin", async () => {
    mocks.session = await signIn(target, "a");
    expect((await getRequestPrincipal())?.orgPermission).toBe("member");
    await setOrgPermission(admin, change(target, "member", "administrator"));
    expect((await getRequestPrincipal())?.orgPermission).toBe("administrator");

    const form = new FormData();
    for (const [key, value] of Object.entries(change(target, "administrator", "member")))
      form.set(key, value);
    form.set("operation", "set_permission");
    await adminAction({}, form);
    expect(mocks.redirect).toHaveBeenCalledWith("/");
    expect((await getRequestPrincipal())?.orgPermission).toBe("member");
    // The same signed-in session can no longer administer.
    form.set("memberId", second);
    expect(await adminAction({}, form)).toEqual({
      error: "You do not have permission to make this change.",
    });
    expect(await permissionOf(second)).toBe("administrator");
  });
});

describe("concurrent permission changes", () => {
  let pool: Pool;
  beforeEach(() => {
    pool = rawPool();
    return () => pool.end();
  });

  /** Commits a raw demotion of `actor` while `op` is proved to be waiting on it. */
  async function demoteDuring(actor: string, op: () => Promise<unknown>, advisory = false) {
    const blocker = await pool.connect();
    let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
    try {
      await blocker.query("begin");
      await blocker.query("select 1 from member where person_id=$1 for no key update", [actor]);
      if (advisory)
        await blocker.query("select pg_advisory_xact_lock($1::bigint)", [
          ADMINISTRATOR_SET_LOCK.toString(),
        ]);
      await blocker.query("update member set org_permission='member' where person_id=$1", [actor]);
      pending = Promise.allSettled([op()]);
      await waitForLockWaiters(pool, 1);
      await blocker.query("commit");
      return (await pending)[0]?.status;
    } finally {
      await blocker.query("rollback").catch(() => {});
      await pending;
      blocker.release();
    }
  }

  it("never lets two administrators demote each other", async () => {
    for (let i = 0; i < 10; i++) {
      await db
        .update(member)
        .set({ orgPermission: "administrator" })
        .where(eq(member.personId, admin));
      await db
        .update(member)
        .set({ orgPermission: "administrator" })
        .where(eq(member.personId, second));
      const results = await Promise.allSettled([
        setOrgPermission(admin, change(second, "administrator", "member")),
        setOrgPermission(second, change(admin, "administrator", "member")),
      ]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(await administrators()).toHaveLength(1);
    }
  });

  it("serializes demotion with archival", async () => {
    for (let i = 0; i < 10; i++) {
      for (const id of [admin, second])
        await db
          .update(member)
          .set({ orgPermission: "administrator", archivedAt: null })
          .where(eq(member.personId, id));
      const results = await Promise.allSettled([
        archiveMember(second, admin),
        setOrgPermission(admin, change(second, "administrator", "member")),
      ]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(await administrators()).toHaveLength(1);
    }
  });

  it("denies CRM, event, document and vertical writes queued behind a demotion", async () => {
    const teamId = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    const writes: Record<string, () => Promise<unknown>> = {
      crm: () => createOrganization(second, { name: "Queued", description: "", website: null }),
      event: () =>
        saveEvent(second, {
          teamId,
          title: "Queued",
          description: "",
          location: "",
          startsAt: "2026-12-01T17:00:00Z",
          endsAt: "2026-12-01T18:00:00Z",
        }),
      document: () =>
        saveDocument(second, {
          teamId,
          title: "Queued",
          description: "",
          url: "https://docs.example.com/queued",
          kind: "other",
        }),
      vertical: () => saveTeam(second, { name: "Queued", slug: "queued", description: "" }),
    };
    for (const [name, write] of Object.entries(writes)) {
      await db
        .update(member)
        .set({ orgPermission: "administrator" })
        .where(eq(member.personId, second));
      // The same input succeeds with authority, so the rejection below is the demotion.
      expect(await demoteDuring(second, write), name).toBe("rejected");
    }
    expect(await db.select().from(organization)).toEqual([]);
    expect(await db.select().from(workspaceEvent)).toEqual([]);
    expect(await db.select().from(workspaceDocument)).toEqual([]);
    expect(await db.select().from(team)).toHaveLength(1);
    await db
      .update(member)
      .set({ orgPermission: "administrator" })
      .where(eq(member.personId, second));
    for (const write of Object.values(writes)) await write();
  });

  it("rolls back access-request decisions queued behind a demotion", async () => {
    const [request] = await db
      .insert(accessRequest)
      .values({ address: `0x${"d".repeat(40)}`, displayName: "New", contact: "x", message: "" })
      .returning();
    const id = request?.id ?? "";
    for (const decide of [approveAccessRequest, denyAccessRequest]) {
      await db
        .update(member)
        .set({ orgPermission: "administrator" })
        .where(eq(member.personId, second));
      expect(await demoteDuring(second, () => decide(id, second), true)).toBe("rejected");
    }
    expect((await db.select().from(accessRequest))[0]?.status).toBe("pending");
    expect(await db.select().from(member)).toHaveLength(3);
    expect(await db.select().from(walletIdentity)).toEqual([]);
  });

  it("waits for an authorized write already in progress", async () => {
    const writer = await pool.connect();
    try {
      await writer.query("begin");
      await writer.query("select 1 from member where person_id=$1 for share", [second]);
      const demotion = setOrgPermission(admin, change(second, "administrator", "member"));
      await waitForLockWaiters(pool, 1);
      expect(await permissionOf(second)).toBe("administrator");
      await writer.query("commit");
      await demotion;
      expect(await permissionOf(second)).toBe("member");
    } finally {
      await writer.query("rollback").catch(() => {});
      writer.release();
    }
  });
});
