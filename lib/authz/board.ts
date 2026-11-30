import { db } from "@/db/client";
import { member, team, teamMembership, workspaceMeeting } from "@/db/schema";
import { and, eq, exists, isNull, or, sql } from "drizzle-orm";
import {
  type PolicyTransaction,
  type Principal,
  type TeamRole,
  canReadTeam,
  getOperationsRole,
  getTeamRole,
  resolvePrincipal,
} from "./policy";

type PolicyDatabase = typeof db | PolicyTransaction;

/** Stable Operations/Partnerships identity, shared with the CRM policy. Never match display names. */
export const OPERATIONS_TEAM_SLUG = "operations-partnerships";

/**
 * Board meeting read authority: administrators, leadership, and members of the
 * Operations/Partnerships vertical (any role). Attendance, project membership,
 * and task assignment never grant it.
 */
export function canReadBoardMeetings(principal: Principal, operationsRole: TeamRole | null) {
  return principal.orgPermission !== "member" || operationsRole !== null;
}

/**
 * Board meeting records, attendance, decisions and reviews. Linked records
 * still require their own read or write authority.
 */
export function canManageBoardMeetings(principal: Principal, operationsRole: TeamRole | null) {
  return principal.orgPermission !== "member" || operationsRole === "lead";
}

export function canCreateBoardTasks(principal: Principal) {
  return principal.orgPermission !== "member";
}

export function canPublishBoardTasks(principal: Principal) {
  return principal.orgPermission !== "member";
}

/** SQL predicate for "the principal can read board-confidential content". */
export function boardReaderScope(principal: Principal) {
  if (principal.orgPermission !== "member") return sql`true`;
  return exists(
    db
      .select({ id: teamMembership.memberId })
      .from(teamMembership)
      .innerJoin(team, eq(team.id, teamMembership.teamId))
      .where(
        and(eq(teamMembership.memberId, principal.memberId), eq(team.slug, OPERATIONS_TEAM_SLUG)),
      ),
  );
}

/**
 * Meeting read scope over the `workspace_meeting` table in the current FROM clause.
 * Vertical meetings retain the existing team scope; board meetings require board read.
 * Use in SQL before pagination, counts, or aggregation.
 */
export function scopeReadableMeetings(principal: Principal) {
  if (principal.orgPermission !== "member") return sql`true`;
  return or(
    and(
      eq(workspaceMeeting.kind, "vertical"),
      exists(
        db
          .select({ id: teamMembership.teamId })
          .from(teamMembership)
          .where(
            and(
              eq(teamMembership.teamId, workspaceMeeting.teamId),
              eq(teamMembership.memberId, principal.memberId),
            ),
          ),
      ),
    ),
    and(eq(workspaceMeeting.kind, "board"), boardReaderScope(principal)),
  );
}

export async function isBoardReader(memberId: string, database: PolicyDatabase = db) {
  const principal = await resolvePrincipal(memberId, database);
  if (!principal) return false;
  return canReadBoardMeetings(principal, await getOperationsRole(memberId, database));
}

/** Reads a single meeting only when the principal may read it; otherwise null (404 semantics). */
export async function getReadableMeetingScope(
  principal: Principal,
  meetingId: string,
  database: PolicyDatabase = db,
) {
  const [record] = await database
    .select({
      id: workspaceMeeting.id,
      kind: workspaceMeeting.kind,
      teamId: workspaceMeeting.teamId,
      createdBy: workspaceMeeting.createdBy,
      archivedAt: workspaceMeeting.archivedAt,
    })
    .from(workspaceMeeting)
    .where(and(eq(workspaceMeeting.id, meetingId), scopeReadableMeetings(principal)));
  return record ?? null;
}

type MeetingScope = {
  kind: "vertical" | "board";
  teamId: string | null;
  createdBy: string;
  archivedAt: Date | null;
};

/** Pure management decision for an already-loaded meeting scope. */
export function canManageMeeting(
  principal: Principal,
  meeting: MeetingScope,
  teamRole: TeamRole | null,
  operationsRole: TeamRole | null,
) {
  if (meeting.archivedAt) return false;
  if (meeting.kind === "board") return canManageBoardMeetings(principal, operationsRole);
  // Preserved vertical rule: readable team content edited by its creator, a team lead, or an administrator.
  return (
    canReadTeam(principal, teamRole) &&
    (principal.orgPermission === "administrator" ||
      meeting.createdBy === principal.memberId ||
      teamRole === "lead")
  );
}

/**
 * Commands involving several records acquire projects, involved members, and
 * the canonical task before taking meeting locks. Meeting-only commands begin
 * with the actor row. The unlocked mode is only a rejection filter before
 * ordered locks. Every mutation still calls the locked mode.
 */
export async function authorizeMeetingMutation(
  tx: PolicyTransaction,
  actorId: string,
  meetingId: string,
  lock = true,
) {
  const principal = await resolvePrincipal(actorId, tx, lock);
  if (!principal) return null;
  const query = tx
    .select()
    .from(workspaceMeeting)
    .where(and(eq(workspaceMeeting.id, meetingId), isNull(workspaceMeeting.archivedAt)));
  const [meeting] = lock ? await query.for("update") : await query;
  if (!meeting) return null;
  const role = meeting.teamId ? await getTeamRole(actorId, meeting.teamId, tx) : null;
  const opsRole = meeting.kind === "board" ? await getOperationsRole(actorId, tx) : null;
  if (!canManageMeeting(principal, meeting, role, opsRole)) return null;
  return { principal, meeting };
}

/** Members who may hold restricted board work: active and board-readable. */
export function boardReaderMembersScope() {
  return and(
    isNull(member.archivedAt),
    or(
      sql`${member.orgPermission} <> 'member'`,
      exists(
        db
          .select({ id: teamMembership.memberId })
          .from(teamMembership)
          .innerJoin(team, eq(team.id, teamMembership.teamId))
          .where(
            and(eq(teamMembership.memberId, member.personId), eq(team.slug, OPERATIONS_TEAM_SLUG)),
          ),
      ),
    ),
  );
}
