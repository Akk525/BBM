import type { PolicyTransaction, ProjectRole, TeamRole } from "@/lib/authz/policy";
import { sql } from "drizzle-orm";

/**
 * Transactional history capture (spec section 4.1). Every supported membership writer calls one
 * of these inside its own transaction, after its locks and its membership write:
 *
 *   1 saveProject (lead insert)          lib/workspace/service.ts
 *   2 setProjectMember (delete)          lib/workspace/service.ts
 *   3 setProjectMember (upsert)          lib/workspace/service.ts
 *   4 setTeamAccess (delete, Stage 2)    lib/authz/team-admin.ts
 *   5 setTeamAccess (upsert, Stage 2)    lib/authz/team-admin.ts
 *   6 Stage 2 seed                       scripts/stage2-seed.ts
 *
 * A new membership writer MUST call capture as well; tests/progression-capture.test.ts asserts the
 * live-row ↔ ongoing-period invariant after every writer.
 *
 * The effective timestamp is computed in SQL after the period rows are locked, at microsecond
 * precision, and one value both closes the predecessor and opens the successor.
 *
 * Migration-derived periods (0013 backfill: day or unknown start, `source = 'migration'`) close
 * like any other ongoing period; their unknown or day-precision start is preserved.
 */
type Scope =
  | { kind: "team"; teamId: string; previous: TeamRole | null; next: TeamRole | null }
  | { kind: "project"; projectId: string; previous: ProjectRole | null; next: ProjectRole | null };

const tables = {
  team: { period: "team_membership_period", role: "team_role_period", scope: "team_id" },
  project: {
    period: "project_membership_period",
    role: "project_role_period",
    scope: "project_id",
  },
} as const;

async function capture(
  tx: PolicyTransaction,
  actorId: string | null,
  memberId: string,
  scope: Scope,
) {
  if (scope.previous === scope.next) return;
  const names = tables[scope.kind];
  const period = sql.raw(`"${names.period}"`);
  const rolePeriod = sql.raw(`"${names.role}"`);
  const scopeColumn = sql.raw(`"${names.scope}"`);
  const scopeId = scope.kind === "team" ? scope.teamId : scope.projectId;

  const membership = (
    await tx.execute<{ id: string }>(sql`
      select id from ${period}
      where member_id = ${memberId} and ${scopeColumn} = ${scopeId} and end_state = 'ongoing'
      for update`)
  ).rows[0];
  const role = membership
    ? (
        await tx.execute<{ id: string; role: string }>(sql`
          select id, role::text from ${rolePeriod}
          where membership_period_id = ${membership.id} and end_state = 'ongoing'
          for update`)
      ).rows[0]
    : undefined;
  const [effective] = (
    await tx.execute<{ t: string }>(sql`
      select greatest(
        clock_timestamp(),
        coalesce(max(start_at) + interval '1 microsecond', '-infinity'::timestamptz)
      )::text as t
      from (
        select start_at from ${period} where id = ${membership?.id ?? null}
        union all select start_at from ${rolePeriod} where id = ${role?.id ?? null}
      ) open_starts`)
  ).rows;
  if (!effective) throw new Error("Effective timestamp unavailable");
  const t = sql`${effective.t}::timestamptz`;

  // The row's original `source` (including 'migration') is never rewritten. A live closure of a
  // row from another source records its own provenance in `end_source`; the start is untouched.
  const close = async (table: typeof period, id: string) =>
    tx.execute(sql`
      update ${table} set end_state = 'ended', end_precision = 'instant', end_at = ${t},
        end_source = case when source = 'live' then null else 'live'::history_source end
      where id = ${id}`);

  if (scope.next === null) {
    if (role) await close(rolePeriod, role.id);
    if (membership) await close(period, membership.id);
    return;
  }

  let membershipId = membership?.id;
  if (!membershipId) {
    // A normal addition starts now. A missing period for a live row that already existed (written
    // outside the supported writers) is opened with an UNKNOWN start: never a fabricated date.
    const started = scope.previous === null;
    const [opened] = (
      await tx.execute<{ id: string }>(sql`
        insert into ${period} (member_id, ${scopeColumn}, start_precision, start_at, end_state, source, recorded_by)
        values (${memberId}, ${scopeId}, ${started ? "instant" : "unknown"}::boundary_precision,
          ${started ? t : null}, 'ongoing', 'live', ${actorId})
        returning id`)
    ).rows;
    membershipId = opened?.id;
  }
  if (role?.role === scope.next) return;
  if (role) await close(rolePeriod, role.id);
  await tx.execute(sql`
    insert into ${rolePeriod} (membership_period_id, member_id, ${scopeColumn}, role, start_precision, start_at, end_state, source, recorded_by)
    values (${membershipId}, ${memberId}, ${scopeId}, ${scope.next}, 'instant', ${t}, 'ongoing', 'live', ${actorId})`);
}

export function captureTeamMembershipChange(
  tx: PolicyTransaction,
  actorId: string | null,
  memberId: string,
  teamId: string,
  previous: TeamRole | null,
  next: TeamRole | null,
) {
  return capture(tx, actorId, memberId, { kind: "team", teamId, previous, next });
}

export function captureProjectMembershipChange(
  tx: PolicyTransaction,
  actorId: string | null,
  memberId: string,
  projectId: string,
  previous: ProjectRole | null,
  next: ProjectRole | null,
) {
  return capture(tx, actorId, memberId, { kind: "project", projectId, previous, next });
}
