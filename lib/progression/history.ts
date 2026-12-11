import { db } from "@/db/client";
import type { PolicyTransaction } from "@/lib/authz/policy";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { ProgressionRuleError } from "./errors";
import {
  lockMember,
  lockProject,
  managerTransaction,
  requireManager,
  requireTeam,
  withIntegrity,
} from "./locks";
import {
  INTERVAL_SELECT,
  type StoredInterval,
  asInterval,
  changedIntervalValues,
  insertRow,
  intervalValues,
  updateRow,
} from "./rows";
import {
  type Boundary,
  type End,
  type Interval,
  boundaryCode,
  isConsistent,
  lowerOf,
  parseBoundary,
  parseEnd,
  relation,
  upperOf,
} from "./temporal";

/**
 * Administrator-only manual history for membership and role periods (spec section 4.2). These
 * commands never write `team_membership` or `project_membership` and never grant access.
 */
type ScopeKind = "team" | "project";
const SCOPES = {
  team: {
    period: "team_membership_period",
    role: "team_role_period",
    column: "team_id",
    roles: ["lead", "member"] as const,
    verb: "history.team",
  },
  project: {
    period: "project_membership_period",
    role: "project_role_period",
    column: "project_id",
    roles: ["lead", "contributor", "viewer"] as const,
    verb: "history.project",
  },
} as const;

type PeriodRow = StoredInterval & { memberId: string; scopeId: string };
type RoleRow = PeriodRow & { membershipPeriodId: string; role: string };

const uuid = z.string().uuid();
const scopeKind = z.enum(["team", "project"]);

async function audit(
  tx: PolicyTransaction,
  actorId: string,
  kind: ScopeKind,
  memberId: string,
  scopeId: string,
  action: string,
  changes: Record<string, { previous: string | null; next: string | null }>,
) {
  // Vertical history is organizational (subject member); project history is scoped to the project.
  const scopeKey = kind === "team" ? "teamId" : "memberId";
  const scopeValue = kind === "team" ? scopeId : memberId;
  await recordWorkspaceActivity(
    tx,
    actorId,
    kind === "team" ? "member" : "project",
    kind === "team" ? memberId : scopeId,
    `${SCOPES[kind].verb}.${action}`,
    { [scopeKey]: { previous: scopeValue, next: scopeValue }, ...changes },
  );
}

async function loadPeriods(
  tx: PolicyTransaction,
  kind: ScopeKind,
  memberId: string,
  scopeId: string,
) {
  const s = SCOPES[kind];
  const result = await tx.execute<PeriodRow>(sql`
    select id, member_id as "memberId", ${sql.raw(s.column)} as "scopeId", ${INTERVAL_SELECT}
    from ${sql.raw(`"${s.period}"`)}
    where member_id = ${memberId} and ${sql.raw(s.column)} = ${scopeId}
    for update`);
  return result.rows;
}

async function loadRoles(
  tx: PolicyTransaction,
  kind: ScopeKind,
  memberId: string,
  scopeId: string,
) {
  const s = SCOPES[kind];
  const result = await tx.execute<RoleRow>(sql`
    select id, member_id as "memberId", ${sql.raw(s.column)} as "scopeId",
      membership_period_id as "membershipPeriodId", role::text as role, ${INTERVAL_SELECT}
    from ${sql.raw(`"${s.role}"`)}
    where member_id = ${memberId} and ${sql.raw(s.column)} = ${scopeId}
    for update`);
  return result.rows;
}

/** Takes the scope's locks in hierarchy order (authority is confirmed at commit, see locks.ts). */
async function lockScope(
  tx: PolicyTransaction,
  kind: ScopeKind,
  memberId: string,
  scopeId: string,
) {
  if (kind === "project") await lockProject(tx, scopeId);
  else await requireTeam(tx, scopeId);
  await lockMember(tx, memberId);
}

function assertConsistent(interval: Interval) {
  if (!isConsistent(interval))
    throw new ProgressionRuleError("The end must not be before the start.");
}

function assertNoDefiniteOverlap(interval: Interval, others: StoredInterval[], label: string) {
  if (others.some((other) => relation(interval, asInterval(other)) === "definite"))
    throw new ProgressionRuleError(
      `This ${label} definitely overlaps an existing ${label} in the same scope.`,
    );
}

/** Strictly before: every possible moment of `a` precedes every possible moment of `b`. */
function strictlyBefore(a: Boundary, b: Boundary) {
  const latestA = upperOf(a);
  const earliestB = lowerOf(b);
  return Boolean(latestA && earliestB && latestA < earliestB);
}

/** A role period cannot lie definitely outside its parent's known boundaries. */
function assertContained(role: Interval, parent: Interval) {
  if (strictlyBefore(role.start, parent.start))
    throw new ProgressionRuleError("A role cannot start before its membership period.");
  if (parent.end.state === "ended") {
    if (role.end.state === "ongoing")
      throw new ProgressionRuleError("An ongoing role requires an ongoing membership period.");
    if (strictlyBefore(parent.end.boundary, role.end.boundary))
      throw new ProgressionRuleError("A role cannot end after its membership period.");
  }
}

const periodInput = z.object({
  scope: scopeKind,
  scopeId: uuid,
  memberId: uuid,
  role: z.string().optional().default(""),
});

export async function recordMembershipPeriod(actorId: string, input: Record<string, unknown>) {
  const data = periodInput.parse(input);
  const interval: Interval = { start: parseBoundary(input, "start"), end: parseEnd(input, false) };
  assertConsistent(interval);
  const roles = SCOPES[data.scope].roles as readonly string[];
  if (data.role && !roles.includes(data.role))
    throw new ProgressionRuleError("Choose a valid role.");
  return managerTransaction(actorId, async (tx) => {
    await lockScope(tx, data.scope, data.memberId, data.scopeId);
    const s = SCOPES[data.scope];
    assertNoDefiniteOverlap(
      interval,
      await loadPeriods(tx, data.scope, data.memberId, data.scopeId),
      "membership period",
    );
    if (data.role)
      assertNoDefiniteOverlap(
        interval,
        await loadRoles(tx, data.scope, data.memberId, data.scopeId),
        "role period",
      );
    const base: [string, ReturnType<typeof sql>][] = [
      ["member_id", sql`${data.memberId}::uuid`],
      [s.column, sql`${data.scopeId}::uuid`],
      ...intervalValues(interval),
      ["source", sql`'manual'::history_source`],
      ["recorded_by", sql`${actorId}::uuid`],
    ];
    const periodId = await withIntegrity(() => insertRow(tx, s.period, base));
    let roleId: string | null = null;
    if (data.role)
      roleId = await withIntegrity(() =>
        insertRow(tx, s.role, [
          ["membership_period_id", sql`${periodId}::uuid`],
          ["role", sql`${data.role}`],
          ...base,
        ]),
      );
    await audit(tx, actorId, data.scope, data.memberId, data.scopeId, "period_recorded", {
      periodId: { previous: null, next: periodId },
      start: { previous: null, next: boundaryCode(interval.start) },
      end: { previous: null, next: boundaryCode(interval.end) },
      ...(roleId
        ? { roleId: { previous: null, next: roleId }, role: { previous: null, next: data.role } }
        : {}),
    });
    return periodId;
  });
}

async function findPeriod(kind: ScopeKind, table: "period" | "role", id: string) {
  const s = SCOPES[kind];
  const result = await db.execute<{ memberId: string; scopeId: string }>(sql`
    select member_id as "memberId", ${sql.raw(s.column)} as "scopeId"
    from ${sql.raw(`"${s[table]}"`)} where id = ${id}`);
  const row = result.rows[0];
  if (!row) throw new WorkspaceAccessError();
  return row;
}

const roleInput = z.object({ scope: scopeKind, periodId: uuid, role: z.string() });

export async function recordRolePeriod(actorId: string, input: Record<string, unknown>) {
  const data = roleInput.parse(input);
  if (!(SCOPES[data.scope].roles as readonly string[]).includes(data.role))
    throw new ProgressionRuleError("Choose a valid role.");
  const interval: Interval = { start: parseBoundary(input, "start"), end: parseEnd(input, false) };
  assertConsistent(interval);
  await requireManagerUnlocked(actorId);
  const owner = await findPeriod(data.scope, "period", data.periodId);
  return managerTransaction(actorId, async (tx) => {
    await lockScope(tx, data.scope, owner.memberId, owner.scopeId);
    const parent = (await loadPeriods(tx, data.scope, owner.memberId, owner.scopeId)).find(
      (row) => row.id === data.periodId,
    );
    if (!parent) throw new WorkspaceAccessError();
    assertContained(interval, asInterval(parent));
    assertNoDefiniteOverlap(
      interval,
      await loadRoles(tx, data.scope, owner.memberId, owner.scopeId),
      "role period",
    );
    const s = SCOPES[data.scope];
    const roleId = await withIntegrity(() =>
      insertRow(tx, s.role, [
        ["membership_period_id", sql`${data.periodId}::uuid`],
        ["member_id", sql`${owner.memberId}::uuid`],
        [s.column, sql`${owner.scopeId}::uuid`],
        ["role", sql`${data.role}`],
        ...intervalValues(interval),
        ["source", sql`'manual'::history_source`],
        ["recorded_by", sql`${actorId}::uuid`],
      ]),
    );
    await audit(tx, actorId, data.scope, owner.memberId, owner.scopeId, "role_recorded", {
      periodId: { previous: data.periodId, next: data.periodId },
      roleId: { previous: null, next: roleId },
      role: { previous: null, next: data.role },
      start: { previous: null, next: boundaryCode(interval.start) },
      end: { previous: null, next: boundaryCode(interval.end) },
    });
    return roleId;
  });
}

async function requireManagerUnlocked(actorId: string) {
  await db.transaction((tx) => requireManager(tx, actorId), { accessMode: "read only" });
}

const correctionInput = z.object({ scope: scopeKind, kind: z.enum(["period", "role"]), id: uuid });

/**
 * Corrects boundaries. Instant boundaries are exact live captures and immutable. A row backed by a
 * current live membership (ongoing) keeps its end and role; only a non-instant start may change.
 * Source, member, scope and original recorder never change.
 */
export async function correctPeriod(actorId: string, input: Record<string, unknown>) {
  const data = correctionInput.parse(input);
  await requireManagerUnlocked(actorId);
  const owner = await findPeriod(data.scope, data.kind, data.id);
  return managerTransaction(actorId, async (tx) => {
    await lockScope(tx, data.scope, owner.memberId, owner.scopeId);
    const periods = await loadPeriods(tx, data.scope, owner.memberId, owner.scopeId);
    const roles = await loadRoles(tx, data.scope, owner.memberId, owner.scopeId);
    const rows: PeriodRow[] = data.kind === "period" ? periods : roles;
    const current = rows.find((row) => row.id === data.id);
    if (!current) throw new WorkspaceAccessError();
    const before = asInterval(current);
    const startIsInstant = before.start.precision === "instant";
    const endIsInstant =
      before.end.state === "ended" && before.end.boundary.precision === "instant";
    if (
      (startIsInstant && input.startPrecision !== undefined) ||
      (endIsInstant && input.endState !== undefined)
    )
      throw new ProgressionRuleError("Exact captured times cannot be corrected.");
    // An ongoing row is backed by a current live membership: its end stays ongoing.
    if (
      before.end.state === "ongoing" &&
      input.endState !== undefined &&
      input.endState !== "ongoing"
    )
      throw new ProgressionRuleError("Current membership ends only through live access changes.");
    const start =
      startIsInstant || input.startPrecision === undefined
        ? before.start
        : parseBoundary(input, "start");
    const end: End =
      before.end.state === "ongoing" || endIsInstant || input.endState === undefined
        ? before.end
        : parseEnd(input, false);
    const after: Interval = { start, end };
    assertConsistent(after);
    assertNoDefiniteOverlap(
      after,
      rows.filter((row) => row.id !== data.id),
      data.kind === "period" ? "membership period" : "role period",
    );
    if (data.kind === "role") {
      const parent = periods.find((row) => row.id === (current as RoleRow).membershipPeriodId);
      if (!parent) throw new WorkspaceAccessError();
      assertContained(after, asInterval(parent));
    } else {
      for (const role of roles.filter((row) => row.membershipPeriodId === data.id))
        assertContained(asInterval(role), after);
    }
    const startCode = { previous: boundaryCode(before.start), next: boundaryCode(after.start) };
    const endCode = { previous: boundaryCode(before.end), next: boundaryCode(after.end) };
    if (startCode.previous === startCode.next && endCode.previous === endCode.next) return;
    const s = SCOPES[data.scope];
    await withIntegrity(() =>
      updateRow(tx, data.kind === "period" ? s.period : s.role, data.id, [
        ...changedIntervalValues(before, after),
        ["corrected_by", sql`${actorId}::uuid`],
        ["corrected_at", sql`now()`],
      ]),
    );
    await audit(tx, actorId, data.scope, owner.memberId, owner.scopeId, `${data.kind}_corrected`, {
      [data.kind === "period" ? "periodId" : "roleId"]: { previous: data.id, next: data.id },
      start: startCode,
      end: endCode,
    });
  });
}

/** Removes a manually recorded row entered in error; the audit row keeps its identifiers and codes. */
export async function deletePeriodInError(actorId: string, input: Record<string, unknown>) {
  const data = correctionInput.parse(input);
  await requireManagerUnlocked(actorId);
  const owner = await findPeriod(data.scope, data.kind, data.id);
  await managerTransaction(actorId, async (tx) => {
    await lockScope(tx, data.scope, owner.memberId, owner.scopeId);
    const s = SCOPES[data.scope];
    const periods = await loadPeriods(tx, data.scope, owner.memberId, owner.scopeId);
    const roles = await loadRoles(tx, data.scope, owner.memberId, owner.scopeId);
    const target = (data.kind === "period" ? periods : roles).find((row) => row.id === data.id);
    if (!target) throw new WorkspaceAccessError();
    if (target.source !== "manual")
      throw new ProgressionRuleError("Only manually recorded history can be deleted as an error.");
    const children =
      data.kind === "period" ? roles.filter((row) => row.membershipPeriodId === data.id) : [];
    if (children.some((row) => row.source !== "manual"))
      throw new ProgressionRuleError("This period contains captured roles and cannot be deleted.");
    for (const role of [...children, ...(data.kind === "role" ? [target as RoleRow] : [])]) {
      await tx.execute(sql`delete from ${sql.raw(`"${s.role}"`)} where id = ${role.id}`);
      await audit(tx, actorId, data.scope, owner.memberId, owner.scopeId, "role_deleted_in_error", {
        roleId: { previous: role.id, next: null },
        periodId: { previous: role.membershipPeriodId, next: role.membershipPeriodId },
        role: { previous: role.role, next: null },
        start: { previous: boundaryCode(asInterval(role).start), next: null },
        end: { previous: boundaryCode(asInterval(role).end), next: null },
      });
    }
    if (data.kind === "period") {
      await tx.execute(sql`delete from ${sql.raw(`"${s.period}"`)} where id = ${data.id}`);
      await audit(
        tx,
        actorId,
        data.scope,
        owner.memberId,
        owner.scopeId,
        "period_deleted_in_error",
        {
          periodId: { previous: data.id, next: null },
          start: { previous: boundaryCode(asInterval(target).start), next: null },
          end: { previous: boundaryCode(asInterval(target).end), next: null },
        },
      );
    }
  });
}
