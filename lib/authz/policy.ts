import { db } from "@/db/client";
import { member, project, projectMembership, team, teamMembership } from "@/db/schema";
import { getSession } from "@/lib/auth/session";
import { and, eq, exists, isNull, or, sql } from "drizzle-orm";

export type PolicyTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type PolicyDatabase = typeof db | PolicyTransaction;

export type Principal = {
  memberId: string;
  orgPermission: "administrator" | "leadership" | "member";
};
export type TeamRole = "lead" | "member";
export type ProjectRole = "lead" | "contributor" | "viewer";

export async function resolvePrincipal(
  memberId: string,
  database: PolicyDatabase = db,
  lock = false,
): Promise<Principal | null> {
  const query = database
    .select({ memberId: member.personId, orgPermission: member.orgPermission })
    .from(member)
    .where(and(eq(member.personId, memberId), isNull(member.archivedAt)));
  const [current] = lock ? await query.for("share") : await query;
  return current ?? null;
}

export async function getRequestPrincipal(): Promise<Principal | null> {
  const session = await getSession();
  return session ? resolvePrincipal(session.memberId) : null;
}

export function canManageMembers(principal: Principal): boolean {
  return principal.orgPermission === "administrator";
}

export function canReadTeam(principal: Principal, role: TeamRole | null): boolean {
  return principal.orgPermission !== "member" || role !== null;
}

export function canCreateProject(principal: Principal, teamRole: TeamRole | null): boolean {
  return principal.orgPermission !== "member" || teamRole === "lead";
}

export function canReadProject(principal: Principal, role: ProjectRole | null): boolean {
  return principal.orgPermission !== "member" || role !== null;
}

export function canEditProject(principal: Principal, role: ProjectRole | null): boolean {
  return principal.orgPermission === "administrator" || role === "lead";
}

export function canManageProjectMembers(principal: Principal, role: ProjectRole | null): boolean {
  return canEditProject(principal, role);
}

export function canEditProjectTasks(principal: Principal, role: ProjectRole | null): boolean {
  return principal.orgPermission !== "member" || role === "lead" || role === "contributor";
}

export function canPublishProjectUpdate(principal: Principal, role: ProjectRole | null): boolean {
  return canEditProject(principal, role) || role === "contributor";
}

export function canReadCrm(principal: Principal, operationsRole: TeamRole | null): boolean {
  return principal.orgPermission !== "member" || operationsRole !== null;
}

export function canWriteCrm(principal: Principal, operationsRole: TeamRole | null): boolean {
  return principal.orgPermission !== "member" || operationsRole === "lead";
}

export async function getTeamRole(
  memberId: string,
  teamId: string,
  database: PolicyDatabase = db,
): Promise<TeamRole | null> {
  const [membership] = await database
    .select({ role: teamMembership.role })
    .from(teamMembership)
    .where(and(eq(teamMembership.memberId, memberId), eq(teamMembership.teamId, teamId)));
  return membership?.role ?? null;
}

export async function getProjectRole(
  memberId: string,
  projectId: string,
  database: PolicyDatabase = db,
): Promise<ProjectRole | null> {
  const [membership] = await database
    .select({ role: projectMembership.role })
    .from(projectMembership)
    .where(
      and(eq(projectMembership.memberId, memberId), eq(projectMembership.projectId, projectId)),
    );
  return membership?.role ?? null;
}

export async function getOperationsRole(
  memberId: string,
  database: PolicyDatabase = db,
): Promise<TeamRole | null> {
  const [membership] = await database
    .select({ role: teamMembership.role })
    .from(teamMembership)
    .innerJoin(team, eq(team.id, teamMembership.teamId))
    .where(and(eq(teamMembership.memberId, memberId), eq(team.slug, "operations-partnerships")));
  return membership?.role ?? null;
}

/** Use in SQL before pagination, counts, or aggregation. */
export function scopeReadableProjects(principal: Principal) {
  if (principal.orgPermission !== "member") return sql`true`;
  return exists(
    db
      .select({ id: projectMembership.projectId })
      .from(projectMembership)
      .where(
        and(
          eq(projectMembership.projectId, project.id),
          eq(projectMembership.memberId, principal.memberId),
        ),
      ),
  );
}

export async function getReadableProject(principal: Principal, projectId: string) {
  const [visible] = await db
    .select()
    .from(project)
    .where(and(eq(project.id, projectId), scopeReadableProjects(principal)));
  return visible ?? null;
}

/** Re-resolve membership inside the caller's write transaction. */
export async function authorizeProjectMutation(
  database: PolicyTransaction,
  memberId: string,
  projectId: string,
  action: "edit_project" | "manage_members" | "edit_tasks" | "publish_update",
): Promise<boolean> {
  // Project first, then member: commands and membership changes share this lock order.
  const [target] = await database
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.id, projectId), isNull(project.archivedAt)))
    .for("update");
  if (!target) return false;
  const principal = await resolvePrincipal(memberId, database, true);
  if (!principal) return false;
  const role = await getProjectRole(memberId, projectId, database);
  if (action === "edit_project") return canEditProject(principal, role);
  if (action === "manage_members") return canManageProjectMembers(principal, role);
  if (action === "publish_update") return canPublishProjectUpdate(principal, role);
  return canEditProjectTasks(principal, role);
}

/** A project link never grants CRM access. Recheck this in CRM transactions. */
export async function authorizeCrm(
  memberId: string,
  action: "read" | "write",
  database: PolicyDatabase = db,
): Promise<boolean> {
  const principal = await resolvePrincipal(memberId, database);
  if (!principal) return false;
  const role = await getOperationsRole(memberId, database);
  return action === "read" ? canReadCrm(principal, role) : canWriteCrm(principal, role);
}
