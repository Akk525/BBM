import { db } from "@/db/client";
import {
  member,
  project,
  projectTeam,
  team,
  teamMembership,
  workspaceDocument,
  workspaceEvent,
  workspaceMeeting,
} from "@/db/schema";
import { resolvePrincipal, scopeReadableProjects } from "@/lib/authz/policy";
import { WorkspaceAccessError, getTeam, readableTeamScope } from "@/lib/workspace/service";
import { and, asc, eq, isNull, sql } from "drizzle-orm";

/** Scope before counts; one query, without fetching a detail page for every team. */
export async function listTeamDirectory(actorId: string) {
  const p = await resolvePrincipal(actorId);
  if (!p) throw new WorkspaceAccessError();
  return db
    .select({
      id: team.id,
      name: team.name,
      description: team.description,
      updatedAt: team.updatedAt,
      memberCount: sql<number>`(select count(*)::int from team_membership tm join member m on m.person_id = tm.member_id where tm.team_id = ${team.id} and m.archived_at is null)`,
      leads: sql<string>`coalesce((select string_agg(m.display_name, ', ' order by m.display_name) from team_membership tm join member m on m.person_id = tm.member_id where tm.team_id = ${team.id} and tm.role = 'lead' and m.archived_at is null), '')`,
      mine: sql<boolean>`exists(select 1 from team_membership tm where tm.team_id = ${team.id} and tm.member_id = ${actorId})`,
    })
    .from(team)
    .where(readableTeamScope(p, team.id))
    .orderBy(asc(team.name));
}

export async function getTeamWorkspace(actorId: string, teamId: string) {
  const detail = await getTeam(actorId, teamId);
  const p = await resolvePrincipal(actorId);
  if (!p) throw new WorkspaceAccessError();
  const [projects, documents, meetings, events] = await Promise.all([
    db
      .select({ id: project.id, name: project.name })
      .from(project)
      .innerJoin(projectTeam, eq(projectTeam.projectId, project.id))
      .where(
        and(eq(projectTeam.teamId, teamId), isNull(project.archivedAt), scopeReadableProjects(p)),
      )
      .orderBy(asc(project.name)),
    db
      .select({ id: workspaceDocument.id, name: workspaceDocument.title })
      .from(workspaceDocument)
      .where(and(eq(workspaceDocument.teamId, teamId), isNull(workspaceDocument.archivedAt)))
      .orderBy(asc(workspaceDocument.title)),
    db
      .select({ id: workspaceMeeting.id, name: workspaceMeeting.title })
      .from(workspaceMeeting)
      .where(and(eq(workspaceMeeting.teamId, teamId), isNull(workspaceMeeting.archivedAt)))
      .orderBy(asc(workspaceMeeting.title)),
    db
      .select({ id: workspaceEvent.id, name: workspaceEvent.title })
      .from(workspaceEvent)
      .where(and(eq(workspaceEvent.teamId, teamId), isNull(workspaceEvent.archivedAt)))
      .orderBy(asc(workspaceEvent.title)),
  ]);
  // Identity candidates are exposed only to administrators using the existing membership service.
  const candidates =
    p.orgPermission === "administrator"
      ? await db
          .select({ id: member.personId, displayName: member.displayName })
          .from(member)
          .where(isNull(member.archivedAt))
          .orderBy(asc(member.displayName))
      : [];
  return {
    ...detail,
    projects,
    documents,
    meetings,
    events,
    candidates,
    canManage: p.orgPermission === "administrator",
  };
}
