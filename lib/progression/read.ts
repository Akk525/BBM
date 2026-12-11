import { db } from "@/db/client";
import {
  member,
  memberLifecycleTransition,
  memberProfile,
  position,
  positionAppointment,
  project,
  projectMembershipPeriod,
  projectRolePeriod,
  team,
  teamMembership,
  teamMembershipPeriod,
  teamRolePeriod,
} from "@/db/schema";
import {
  type PolicyTransaction,
  type Principal,
  resolvePrincipal,
  scopeReadableProjects,
} from "@/lib/authz/policy";
import {
  canFilterByLifecycle,
  canManageAccounts,
  canManageProgression,
  canReadOrganizationalHistory,
  canReadPersonalProgression,
} from "@/lib/authz/progression";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { and, asc, eq, ilike, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { ProgressionFilterError } from "./errors";
import { epochMicros } from "./instant";
import { LIFECYCLE_STAGES, type Transition, orderTransitions, transitionOf } from "./lifecycle";
import { type Interval, formatInterval, intervalOf, relation } from "./temporal";

/**
 * Permission-aware read models (spec section 6). Each runs in ONE repeatable-read, read-only
 * transaction; the viewer's principal and grants are resolved inside it so authorization and rows
 * share a snapshot. Restricted sections are omitted from results, never returned as nulls.
 */
function snapshot<T>(read: (tx: PolicyTransaction) => Promise<T>) {
  return db.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function viewer(tx: PolicyTransaction, actorId: string): Promise<Principal> {
  const principal = await resolvePrincipal(actorId, tx);
  if (!canReadOrganizationalHistory(principal)) throw new WorkspaceAccessError();
  return principal;
}

type IntervalColumns = Parameters<typeof intervalOf>[0];
function intervalFields(row: IntervalColumns) {
  const interval = intervalOf(row);
  return {
    interval,
    display: formatInterval(interval),
    datesIncomplete:
      interval.start.precision === "unknown" ||
      (interval.end.state === "ended" && interval.end.boundary.precision === "unknown"),
  };
}

/** Latest lifecycle stage per member: transitions are validated to be totally ordered. */
const latestStage = sql<string | null>`(
  select t.stage::text from ${memberLifecycleTransition} t where t.member_id = ${member.personId}
  order by progression_lower(t.effective_precision, null, t.effective_date, t.effective_year, t.effective_season) desc
  limit 1)`;

const listInput = z.object({
  view: z.enum(["current", "all"]).optional().default("current"),
  q: z.string().trim().max(100).optional().default(""),
  team: z
    .union([z.literal(""), z.string().uuid()])
    .optional()
    .default(""),
  lifecycle: z
    .union([z.literal(""), z.enum(LIFECYCLE_STAGES)])
    .optional()
    .default(""),
});

export type MemberRow = {
  id: string;
  displayName: string;
  appointments: { positionId: string; title: string }[];
  verticals: { teamId: string; name: string; role: string }[];
};

/**
 * Current directory (unarchived accounts) or All people (every member, archived included). Both
 * views return identical fields; archival, lifecycle and reasons are never serialized here.
 */
export async function listMembers(actorId: string, input: unknown = {}) {
  return snapshot(async (tx) => {
    const p = await viewer(tx, actorId);
    const parsed = listInput.safeParse(input);
    if (!parsed.success) throw new ProgressionFilterError();
    const filters = parsed.data;
    // Field-level authorization precedes filtering, sorting and counting.
    if (filters.lifecycle && !canFilterByLifecycle(p)) throw new ProgressionFilterError();
    const teams = await tx
      .select({ id: team.id, name: team.name })
      .from(team)
      .orderBy(asc(team.name));
    if (filters.team && !teams.some((entry) => entry.id === filters.team))
      throw new ProgressionFilterError();
    const members = await tx
      .select({ id: member.personId, displayName: member.displayName })
      .from(member)
      .where(
        and(
          filters.view === "current" ? isNull(member.archivedAt) : undefined,
          filters.q
            ? ilike(member.displayName, `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`)
            : undefined,
          filters.team
            ? sql`exists (select 1 from ${teamMembership} tm where tm.member_id = ${member.personId} and tm.team_id = ${filters.team})`
            : undefined,
          filters.lifecycle ? sql`${latestStage} = ${filters.lifecycle}` : undefined,
        ),
      )
      .orderBy(asc(member.displayName), asc(member.personId));
    const ids = members.map((entry) => entry.id);
    const [appointments, verticals] = ids.length
      ? await Promise.all([
          tx
            .select({
              memberId: positionAppointment.memberId,
              positionId: position.id,
              title: position.title,
            })
            .from(positionAppointment)
            .innerJoin(position, eq(position.id, positionAppointment.positionId))
            .where(
              and(
                inArray(positionAppointment.memberId, ids),
                eq(positionAppointment.endState, "ongoing"),
              ),
            )
            .orderBy(asc(position.title)),
          tx
            .select({
              memberId: teamMembership.memberId,
              teamId: team.id,
              name: team.name,
              role: teamMembership.role,
            })
            .from(teamMembership)
            .innerJoin(team, eq(team.id, teamMembership.teamId))
            .where(inArray(teamMembership.memberId, ids))
            .orderBy(asc(team.name)),
        ])
      : [[], []];
    const rows: MemberRow[] = members.map((entry) => ({
      id: entry.id,
      displayName: entry.displayName,
      appointments: appointments
        .filter((row) => row.memberId === entry.id)
        .map(({ positionId, title }) => ({ positionId, title })),
      verticals: verticals
        .filter((row) => row.memberId === entry.id)
        .map(({ teamId, name, role }) => ({ teamId, name, role })),
    }));
    return { rows, teams, filters, canFilterLifecycle: canFilterByLifecycle(p) };
  });
}

export async function getMemberProfile(actorId: string, memberId: string) {
  if (!z.string().uuid().safeParse(memberId).success) throw new WorkspaceAccessError();
  return snapshot(async (tx) => {
    const p = await viewer(tx, actorId);
    const [subject] = await tx
      .select({
        id: member.personId,
        displayName: member.displayName,
        archivedAt: member.archivedAt,
        orgPermission: member.orgPermission,
      })
      .from(member)
      .where(eq(member.personId, memberId));
    if (!subject) throw new WorkspaceAccessError();

    const appointmentRows = await tx
      .select({
        row: positionAppointment,
        positionTitle: position.title,
        positionArchivedAt: position.archivedAt,
      })
      .from(positionAppointment)
      .innerJoin(position, eq(position.id, positionAppointment.positionId))
      .where(eq(positionAppointment.memberId, memberId));
    const appointments = appointmentRows
      .map(({ row, positionTitle, positionArchivedAt }) => ({
        id: row.id,
        positionId: row.positionId,
        positionTitle,
        positionArchived: Boolean(positionArchivedAt),
        title: row.titleAtAppointment,
        source: row.source,
        corrected: Boolean(row.correctedAt),
        ...intervalFields(row),
      }))
      .sort(byStart);

    const teamPeriods = await tx
      .select({ row: teamMembershipPeriod, teamName: team.name })
      .from(teamMembershipPeriod)
      .innerJoin(team, eq(team.id, teamMembershipPeriod.teamId))
      .where(eq(teamMembershipPeriod.memberId, memberId));
    const teamRoles = await tx
      .select()
      .from(teamRolePeriod)
      .where(eq(teamRolePeriod.memberId, memberId));
    const verticalHistory = teamPeriods
      .map(({ row, teamName }) => ({
        id: row.id,
        teamId: row.teamId,
        teamName,
        source: row.source,
        corrected: Boolean(row.correctedAt),
        ...intervalFields(row),
        roles: teamRoles
          .filter((role) => role.membershipPeriodId === row.id)
          .map((role) => ({
            id: role.id,
            role: role.role,
            source: role.source,
            corrected: Boolean(role.correctedAt),
            ...intervalFields(role),
          }))
          .sort(byStart),
      }))
      .sort(byStart);

    // Only projects the viewer can read NOW; hidden projects contribute no rows, names, IDs or counts.
    const projectPeriods = await tx
      .select({
        row: projectMembershipPeriod,
        projectName: project.name,
        projectArchivedAt: project.archivedAt,
      })
      .from(projectMembershipPeriod)
      .innerJoin(project, eq(project.id, projectMembershipPeriod.projectId))
      .where(and(eq(projectMembershipPeriod.memberId, memberId), scopeReadableProjects(p)));
    const readablePeriodIds = projectPeriods.map(({ row }) => row.id);
    const projectRoles = readablePeriodIds.length
      ? await tx
          .select()
          .from(projectRolePeriod)
          .where(inArray(projectRolePeriod.membershipPeriodId, readablePeriodIds))
      : [];
    const projectHistory = projectPeriods
      .map(({ row, projectName, projectArchivedAt }) => ({
        id: row.id,
        projectId: row.projectId,
        projectName,
        projectArchived: Boolean(projectArchivedAt),
        source: row.source,
        corrected: Boolean(row.correctedAt),
        ...intervalFields(row),
        roles: projectRoles
          .filter((role) => role.membershipPeriodId === row.id)
          .map((role) => ({
            id: role.id,
            role: role.role,
            source: role.source,
            corrected: Boolean(role.correctedAt),
            ...intervalFields(role),
          }))
          .sort(byStart),
      }))
      .sort(byStart);

    const profile: {
      member: { id: string; displayName: string };
      appointments: typeof appointments;
      verticalHistory: typeof verticalHistory;
      projectHistory: typeof projectHistory;
      personal?: {
        lifecycle: Transition[];
        cohort: { year: number; season: string } | null;
        expectedGraduation: { year: number; season: string } | null;
      };
      account?: { archived: boolean; orgPermission: string };
      canManage: boolean;
    } = {
      member: { id: subject.id, displayName: subject.displayName },
      appointments,
      verticalHistory,
      projectHistory,
      canManage: canManageProgression(p),
    };
    if (canReadPersonalProgression(p, memberId)) {
      const transitions = (
        await tx
          .select()
          .from(memberLifecycleTransition)
          .where(eq(memberLifecycleTransition.memberId, memberId))
      ).map(transitionOf);
      const [stored] = await tx
        .select()
        .from(memberProfile)
        .where(eq(memberProfile.memberId, memberId));
      profile.personal = {
        lifecycle: orderTransitions(transitions),
        cohort:
          stored?.cohortYear && stored.cohortSeason
            ? { year: stored.cohortYear, season: stored.cohortSeason }
            : null,
        expectedGraduation:
          stored?.graduationYear && stored.graduationSeason
            ? { year: stored.graduationYear, season: stored.graduationSeason }
            : null,
      };
    }
    if (canManageAccounts(p))
      profile.account = {
        archived: Boolean(subject.archivedAt),
        orgPermission: subject.orgPermission,
      };
    return profile;
  });
}

function byStart<T extends { interval: Interval }>(a: T, b: T) {
  // Display order in epoch microseconds (exact in a double until the year 2255), so captured
  // changes within one millisecond keep their order.
  const key = (value: T) => {
    const s = value.interval.start;
    if (s.precision === "instant") return Number(epochMicros(s.at));
    if (s.precision === "day") return Date.parse(`${s.date}T12:00:00Z`) * 1000;
    if (s.precision === "semester")
      return Date.UTC(s.year, s.season === "spring" ? 0 : s.season === "summer" ? 5 : 7, 16) * 1000;
    return Number.NEGATIVE_INFINITY;
  };
  return key(a) - key(b);
}

export async function listPositions(actorId: string) {
  return snapshot(async (tx) => {
    const p = await viewer(tx, actorId);
    const positions = await tx
      .select({ row: position, teamName: team.name })
      .from(position)
      .leftJoin(team, eq(team.id, position.teamId))
      .orderBy(asc(position.title));
    const holders = await tx
      .select({
        positionId: positionAppointment.positionId,
        memberId: member.personId,
        displayName: member.displayName,
      })
      .from(positionAppointment)
      .innerJoin(member, eq(member.personId, positionAppointment.memberId))
      .where(eq(positionAppointment.endState, "ongoing"))
      .orderBy(asc(member.displayName));
    return {
      canManage: canManageProgression(p),
      positions: positions.map(({ row, teamName }) => ({
        id: row.id,
        title: row.title,
        teamId: row.teamId,
        teamName,
        seatLimit: row.seatLimit,
        archived: Boolean(row.archivedAt),
        currentHolders: holders
          .filter((holder) => holder.positionId === row.id)
          .map(({ memberId, displayName }) => ({ memberId, displayName })),
      })),
    };
  });
}

/** Holder history including archived members; "uncertain" marks possible-but-unproven overlaps. */
export async function getPositionHistory(actorId: string, positionId: string) {
  if (!z.string().uuid().safeParse(positionId).success) throw new WorkspaceAccessError();
  return snapshot(async (tx) => {
    const p = await viewer(tx, actorId);
    const [record] = await tx
      .select({ row: position, teamName: team.name })
      .from(position)
      .leftJoin(team, eq(team.id, position.teamId))
      .where(eq(position.id, positionId));
    if (!record) throw new WorkspaceAccessError();
    const rows = await tx
      .select({ row: positionAppointment, displayName: member.displayName })
      .from(positionAppointment)
      .innerJoin(member, eq(member.personId, positionAppointment.memberId))
      .where(eq(positionAppointment.positionId, positionId));
    const appointments = rows.map(({ row, displayName }) => ({
      id: row.id,
      memberId: row.memberId,
      displayName,
      title: row.titleAtAppointment,
      source: row.source,
      ...intervalFields(row),
    }));
    return {
      canManage: canManageProgression(p),
      position: {
        id: record.row.id,
        title: record.row.title,
        teamName: record.teamName,
        seatLimit: record.row.seatLimit,
        archived: Boolean(record.row.archivedAt),
      },
      appointments: appointments
        .map((entry) => ({
          ...entry,
          uncertainOverlap: appointments.some(
            (other) =>
              other.id !== entry.id && relation(entry.interval, other.interval) === "uncertain",
          ),
        }))
        .sort(byStart)
        .reverse(),
    };
  });
}

/** Unarchived accounts whose latest lifecycle stage is inactive or alumni. Nothing changes automatically. */
export async function getAccessReview(actorId: string) {
  return snapshot(async (tx) => {
    const p = await viewer(tx, actorId);
    if (!canManageAccounts(p)) throw new WorkspaceAccessError();
    const rows = await tx
      .select({
        id: member.personId,
        displayName: member.displayName,
        orgPermission: member.orgPermission,
        stage: latestStage,
      })
      .from(member)
      .where(and(isNull(member.archivedAt), sql`${latestStage} in ('inactive', 'alumni')`))
      .orderBy(asc(member.displayName));
    return rows;
  });
}

/** Selector choices for administrator forms. Only administrators receive them. */
export async function getProgressionChoices(actorId: string) {
  return snapshot(async (tx) => {
    const p = await viewer(tx, actorId);
    if (!canManageProgression(p)) throw new WorkspaceAccessError();
    const [teams, projects, positions, members] = await Promise.all([
      tx.select({ id: team.id, name: team.name }).from(team).orderBy(asc(team.name)),
      tx
        .select({ id: project.id, name: project.name })
        .from(project)
        .where(scopeReadableProjects(p))
        .orderBy(asc(project.name)),
      tx
        .select({ id: position.id, title: position.title })
        .from(position)
        .where(isNull(position.archivedAt))
        .orderBy(asc(position.title)),
      tx
        .select({ id: member.personId, name: member.displayName })
        .from(member)
        .orderBy(asc(member.displayName), asc(member.personId)),
    ]);
    return { teams, projects, positions, members };
  });
}
