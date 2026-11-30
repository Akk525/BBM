import { db } from "@/db/client";
import {
  member,
  project,
  projectMembership,
  projectTask,
  projectTeam,
  team,
  teamMembership,
} from "@/db/schema";
import {
  type PolicyTransaction,
  type Principal,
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
import { type SQL, and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { scopeReadableProjectTasks } from "./project-scope";
import { redactTaskProvenance, taskConfidentialityScope, taskSourceVisible } from "./visibility";

/** The single task read predicate. Requires `team` and left-joined `project` in the FROM clause. */
function taskReadScope(p: Principal, historical = false) {
  return and(
    or(
      and(
        isNull(projectTask.projectId),
        readableTeamScope(p, team.id),
        historical ? undefined : isNull(projectTask.archivedAt),
        taskConfidentialityScope(p),
      ),
      scopeReadableProjectTasks(p, historical),
    ),
  );
}
/** Uses the same task scope for preliminary and locked reads. */
export async function findReadableTask(
  tx: PolicyTransaction,
  p: Principal,
  taskId: string,
  options: { historical?: boolean; lock?: boolean } = {},
) {
  const query = tx
    .select({ task: projectTask })
    .from(projectTask)
    .innerJoin(team, eq(team.id, projectTask.teamId))
    .leftJoin(project, eq(project.id, projectTask.projectId))
    .where(and(eq(projectTask.id, taskId), taskReadScope(p, options.historical)));
  const [row] = options.lock ? await query.for("share", { of: projectTask }) : await query;
  return row?.task ?? null;
}

type TaskFilters = {
  teamId?: string;
  taskId?: string;
  assigneeId?: string;
  meetingId?: string;
  reviewTaskIds?: string[];
  predicate?: SQL;
};

async function readableTasks(
  actorId: string,
  filters: TaskFilters = {},
  database: typeof db | PolicyTransaction = db,
) {
  const { teamId, taskId, assigneeId, meetingId, reviewTaskIds, predicate } = filters;
  const p = await resolvePrincipal(actorId, database);
  if (!p) throw new WorkspaceAccessError();
  if (reviewTaskIds?.length === 0) return [];
  return database
    .select({
      task: projectTask,
      assigneeName: member.displayName,
      projectName: project.name,
      projectArchivedAt: project.archivedAt,
      teamName: team.name,
      projectRole: projectMembership.role,
      sourceVisible: taskSourceVisible(p),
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
        taskReadScope(p, Boolean(reviewTaskIds)),
        predicate,
        reviewTaskIds ? inArray(projectTask.id, reviewTaskIds) : undefined,
        teamId ? eq(projectTask.teamId, teamId) : undefined,
        taskId ? eq(projectTask.id, taskId) : undefined,
        assigneeId ? eq(projectTask.assigneeId, assigneeId) : undefined,
        // Provenance filters apply only where the viewer can read the source meeting.
        meetingId ? and(eq(projectTask.meetingId, meetingId), taskSourceVisible(p)) : undefined,
      ),
    )
    .orderBy(asc(projectTask.createdAt), asc(projectTask.id))
    .then(async (rows) => {
      // Vertical-only task authority is per responsible vertical, including in cross-vertical lists.
      const leads = new Set(
        (
          await database
            .select({ teamId: teamMembership.teamId })
            .from(teamMembership)
            .where(and(eq(teamMembership.memberId, actorId), eq(teamMembership.role, "lead")))
        ).map((row) => row.teamId),
      );
      return rows.map((row) => ({
        ...redactTaskProvenance(row.task, row.sourceVisible),
        teamName: row.teamName,
        projectName: row.projectName,
        projectArchivedAt: row.projectArchivedAt,
        assigneeName: row.assigneeName,
        canEdit: row.task.projectId
          ? canEditProjectTasks(p, row.projectRole)
          : p.orgPermission === "administrator" || leads.has(row.task.teamId),
      }));
    });
}
export async function getTask(actorId: string, id: string) {
  z.string().uuid().parse(id);
  const [task] = await readableTasks(actorId, { taskId: id });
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
    readableTasks(actorId, { teamId }),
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

/** Assigned work across project and vertical-only tasks, with the same read scope as every board. */
export async function listAssignedTasks(actorId: string) {
  return readableTasks(actorId, { assigneeId: actorId });
}
/** Action items originating from a meeting the viewer can read. */
export async function listMeetingTasks(actorId: string, meetingId: string, tx?: PolicyTransaction) {
  z.string().uuid().parse(meetingId);
  return readableTasks(actorId, { meetingId }, tx);
}
/** All readable meeting-origin tasks, for the Meetings & Decisions action item register. */
export async function listReadableTasks(actorId: string, tx?: PolicyTransaction, predicate?: SQL) {
  return readableTasks(actorId, { predicate }, tx);
}

/** Historical scope is available only for task IDs selected by an authorized meeting review. */
export async function listReviewedTasks(tx: PolicyTransaction, actorId: string, taskIds: string[]) {
  return readableTasks(actorId, { reviewTaskIds: taskIds }, tx);
}
