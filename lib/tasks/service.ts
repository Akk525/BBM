import { db } from "@/db/client";
import { member, project, projectMembership, projectTask, projectTeam, team } from "@/db/schema";
import {
  canEditProjectTasks,
  getTeamRole,
  resolvePrincipal,
  scopeReadableProjects,
} from "@/lib/authz/policy";
import {
  WorkspaceAccessError,
  getTeam,
  listProjects,
  readableTeamScope,
} from "@/lib/workspace/service";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";

async function readableTasks(actorId: string, teamId?: string, taskId?: string) {
  const p = await resolvePrincipal(actorId);
  if (!p) throw new WorkspaceAccessError();
  return db
    .select({
      task: projectTask,
      assigneeName: member.displayName,
      projectName: project.name,
      teamName: team.name,
      projectRole: projectMembership.role,
    })
    .from(projectTask)
    .innerJoin(team, eq(team.id, projectTask.teamId))
    .leftJoin(project, eq(project.id, projectTask.projectId))
    .leftJoin(member, eq(member.personId, projectTask.assigneeId))
    .leftJoin(
      projectMembership,
      and(eq(projectMembership.projectId, project.id), eq(projectMembership.memberId, actorId)),
    )
    .where(
      and(
        isNull(projectTask.archivedAt),
        or(
          and(isNull(projectTask.projectId), readableTeamScope(p, team.id)),
          and(
            isNull(project.archivedAt),
            scopeReadableProjects(p),
            eq(project.id, projectTask.projectId),
          ),
        ),
        teamId ? eq(projectTask.teamId, teamId) : undefined,
        taskId ? eq(projectTask.id, taskId) : undefined,
      ),
    )
    .orderBy(asc(projectTask.createdAt), asc(projectTask.id))
    .then(async (rows) => {
      const role = teamId ? await getTeamRole(actorId, teamId) : null;
      return rows.map((row) => ({
        ...row.task,
        teamName: row.teamName,
        projectName: row.projectName,
        assigneeName: row.assigneeName,
        canEdit: row.task.projectId
          ? canEditProjectTasks(p, row.projectRole)
          : p.orgPermission === "administrator" || role === "lead",
      }));
    });
}
export async function getTask(actorId: string, id: string) {
  z.string().uuid().parse(id);
  const [task] = await readableTasks(actorId, undefined, id);
  if (!task) throw new WorkspaceAccessError();
  if (!task.projectId) {
    const p = await resolvePrincipal(actorId);
    task.canEdit =
      p?.orgPermission === "administrator" || (await getTeamRole(actorId, task.teamId)) === "lead";
  }
  return task;
}
export async function getTeamBoard(actorId: string, teamId: string) {
  const { people } = await getTeam(actorId, teamId);
  const p = await resolvePrincipal(actorId);
  if (!p) throw new WorkspaceAccessError();
  const [tasks, allProjects, projectMembers] = await Promise.all([
    readableTasks(actorId, teamId),
    listProjects(actorId),
    db
      .select({
        projectId: projectMembership.projectId,
        memberId: projectMembership.memberId,
        name: member.displayName,
        role: projectMembership.role,
      })
      .from(projectMembership)
      .innerJoin(project, eq(project.id, projectMembership.projectId))
      .innerJoin(
        projectTeam,
        and(eq(projectTeam.projectId, project.id), eq(projectTeam.teamId, teamId)),
      )
      .innerJoin(member, eq(member.personId, projectMembership.memberId))
      .where(and(scopeReadableProjects(p), isNull(project.archivedAt), isNull(member.archivedAt))),
  ]);
  return {
    tasks,
    people,
    projects: allProjects.filter(
      (project) =>
        project.verticals.some((vertical) => vertical.id === teamId) && project.canEditTasks,
    ),
    projectMembers,
    canCreate:
      p.orgPermission === "administrator" || (await getTeamRole(actorId, teamId)) === "lead",
  };
}
