import { db } from "@/db/client";
import {
  member,
  project,
  projectMembership,
  projectMilestoneTask,
  projectTask,
  projectTeam,
  team,
  teamMembership,
  workspaceDecision,
  workspaceDocument,
  workspaceEvent,
  workspaceMeeting,
} from "@/db/schema";
import {
  boardReaderMembersScope,
  canCreateBoardTasks,
  canReadBoardMeetings,
  scopeReadableMeetings,
} from "@/lib/authz/board";
import {
  type PolicyTransaction,
  type Principal,
  authorizeProjectMutation,
  canCreateProject,
  canEditProject,
  canEditProjectTasks,
  canReadTeam,
  getOperationsRole,
  getProjectRole,
  getTeamRole,
  resolvePrincipal,
  scopeReadableProjects,
} from "@/lib/authz/policy";
import { assertReviewDateEditable } from "@/lib/meetings/review-integrity";
import { captureProjectMembershipChange } from "@/lib/progression/capture";
import { scopeReadableProjectTasks } from "@/lib/tasks/project-scope";
import { findReadableTask } from "@/lib/tasks/service";
import { redactTaskProvenance, taskSourceVisible } from "@/lib/tasks/visibility";
import { and, asc, desc, eq, exists, inArray, isNull, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import { recordWorkspaceActivity } from "./audit";
import {
  documentInput,
  eventInput,
  meetingInput,
  projectInput,
  taskInput,
  teamInput,
} from "./validation";

function required<T>(value: T | undefined): T {
  if (!value) throw new WorkspaceAccessError();
  return value;
}
export class WorkspaceAccessError extends Error {
  constructor() {
    super("This record is unavailable or you do not have permission to change it.");
  }
}
async function principalFor(id: string, database: typeof db | PolicyTransaction = db) {
  const principal = await resolvePrincipal(id, database);
  if (!principal) throw new WorkspaceAccessError();
  return principal;
}
export function readableTeamScope(principal: Principal, teamId: AnyPgColumn) {
  if (principal.orgPermission !== "member") return sql`true`;
  return exists(
    db
      .select({ id: teamMembership.teamId })
      .from(teamMembership)
      .where(
        and(eq(teamMembership.teamId, teamId), eq(teamMembership.memberId, principal.memberId)),
      ),
  );
}
export async function listTeams(memberId: string) {
  const p = await principalFor(memberId);
  return db.select().from(team).where(readableTeamScope(p, team.id)).orderBy(asc(team.name));
}
export async function getTeam(memberId: string, id: string) {
  z.string().uuid().parse(id);
  const p = await principalFor(memberId);
  const [record] = await db
    .select()
    .from(team)
    .where(and(eq(team.id, id), readableTeamScope(p, team.id)));
  if (!record) throw new WorkspaceAccessError();
  const people = await db
    .select({
      id: member.personId,
      name: member.displayName,
      role: teamMembership.role,
      joinedAt: teamMembership.joinedAt,
    })
    .from(teamMembership)
    .innerJoin(member, eq(member.personId, teamMembership.memberId))
    .where(and(eq(teamMembership.teamId, id), isNull(member.archivedAt)))
    .orderBy(asc(member.displayName));
  return { record, people };
}
export async function saveTeam(memberId: string, input: unknown, id?: string) {
  const data = teamInput.parse(input);
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    // Locks the actor's member row, so a concurrent demotion or archival waits for this write.
    const p = await resolvePrincipal(memberId, tx, true);
    if (p?.orgPermission !== "administrator") throw new WorkspaceAccessError();
    if (id) {
      const [existing] = await tx.select().from(team).where(eq(team.id, id));
      if (!existing || existing.slug !== data.slug) throw new WorkspaceAccessError();
      const [row] = await tx
        .update(team)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(team.id, id))
        .returning();
      if (!row) throw new WorkspaceAccessError();
      return required(row).id;
    }
    const [row] = await tx.insert(team).values(data).returning();
    return required(row).id;
  });
}
export async function listProjects(memberId: string, database: typeof db | PolicyTransaction = db) {
  const p = await principalFor(memberId, database);
  const rows = await database
    .select({ project, teamName: team.name, role: projectMembership.role })
    .from(project)
    .leftJoin(team, eq(team.id, project.teamId))
    .leftJoin(
      projectMembership,
      and(eq(projectMembership.projectId, project.id), eq(projectMembership.memberId, memberId)),
    )
    .where(and(scopeReadableProjects(p), isNull(project.archivedAt)))
    .orderBy(asc(project.name));
  const leads = await database
    .select({ projectId: project.id, name: member.displayName })
    .from(projectMembership)
    .innerJoin(project, eq(project.id, projectMembership.projectId))
    .innerJoin(member, eq(member.personId, projectMembership.memberId))
    .where(
      and(
        scopeReadableProjects(p),
        isNull(project.archivedAt),
        isNull(member.archivedAt),
        eq(projectMembership.role, "lead"),
      ),
    )
    .orderBy(asc(member.displayName));
  const participation = await database
    .select({ projectId: project.id, id: team.id, name: team.name })
    .from(projectTeam)
    .innerJoin(project, eq(project.id, projectTeam.projectId))
    .innerJoin(team, eq(team.id, projectTeam.teamId))
    .where(and(scopeReadableProjects(p), isNull(project.archivedAt)))
    .orderBy(asc(team.name));
  return rows.map((row) => ({
    ...row.project,
    leads: leads
      .filter((lead) => lead.projectId === row.project.id)
      .map((lead) => lead.name)
      .join(", "),
    teamName: row.teamName,
    verticals: participation
      .filter((entry) => entry.projectId === row.project.id)
      .map(({ id, name }) => ({ id, name })),
    role: row.role,
    canEdit: canEditProject(p, row.role),
    canEditTasks: canEditProjectTasks(p, row.role),
  }));
}
export async function getProject(memberId: string, id: string) {
  z.string().uuid().parse(id);
  const p = await principalFor(memberId);
  const [record] = await db
    .select()
    .from(project)
    .where(and(eq(project.id, id), scopeReadableProjects(p)));
  if (!record) throw new WorkspaceAccessError();
  const role = await getProjectRole(memberId, id);
  const people = await db
    .select({ id: member.personId, name: member.displayName, role: projectMembership.role })
    .from(projectMembership)
    .innerJoin(member, eq(member.personId, projectMembership.memberId))
    .where(and(eq(projectMembership.projectId, id), isNull(member.archivedAt)))
    .orderBy(asc(member.displayName));
  const tasks = await listTasks(memberId, { projectId: id });
  const canEdit = !record.archivedAt && canEditProject(p, role);
  const candidates = canEdit
    ? await db
        .select({ id: member.personId, name: member.displayName })
        .from(member)
        .where(isNull(member.archivedAt))
        .orderBy(asc(member.displayName))
    : [];
  const verticals = await db
    .select({ id: team.id, name: team.name })
    .from(projectTeam)
    .innerJoin(team, eq(team.id, projectTeam.teamId))
    .where(eq(projectTeam.projectId, id))
    .orderBy(asc(team.name));
  const verticalChoices = canEdit
    ? await db.select({ id: team.id, name: team.name }).from(team).orderBy(asc(team.name))
    : [];
  return {
    record,
    people,
    tasks,
    canEdit,
    canEditTasks: !record.archivedAt && canEditProjectTasks(p, role),
    candidates,
    verticals,
    verticalChoices,
  };
}
async function addParticipation(
  tx: PolicyTransaction,
  actorId: string,
  projectId: string,
  teamId: string,
) {
  const [added] = await tx
    .insert(projectTeam)
    .values({ projectId, teamId, createdBy: actorId })
    .onConflictDoNothing()
    .returning();
  if (added)
    await recordWorkspaceActivity(tx, actorId, "project", projectId, "vertical_added", {
      teamId: { previous: null, next: teamId },
    });
}
export async function saveProject(memberId: string, input: unknown, id?: string) {
  const data = projectInput.parse(input);
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    if (id) {
      if (!(await authorizeProjectMutation(tx, memberId, id, "edit_project")))
        throw new WorkspaceAccessError();
      const [old] = await tx.select().from(project).where(eq(project.id, id));
      if (!old || (old.teamId && !data.teamId)) throw new WorkspaceAccessError();
      if (data.teamId && data.teamId !== old.teamId) {
        await addParticipation(tx, memberId, id, data.teamId);
        await recordWorkspaceActivity(tx, memberId, "project", id, "lead_vertical_changed", {
          teamId: { previous: old.teamId, next: data.teamId },
        });
      }
      await tx
        .update(project)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(project.id, id));
      return id;
    }
    const p = await resolvePrincipal(memberId, tx, true);
    if (!p || !data.teamId) throw new WorkspaceAccessError();
    const [targetTeam] = await tx
      .select({ id: team.id })
      .from(team)
      .where(eq(team.id, data.teamId));
    if (!targetTeam || !canCreateProject(p, await getTeamRole(memberId, data.teamId, tx)))
      throw new WorkspaceAccessError();
    const [created] = await tx.insert(project).values(data).returning();
    const projectId = required(created).id;
    // The compatibility trigger creates the initial lead row for old writers as well.
    await tx
      .update(projectTeam)
      .set({ createdBy: memberId })
      .where(and(eq(projectTeam.projectId, projectId), eq(projectTeam.teamId, data.teamId)));
    await tx.insert(projectMembership).values({ projectId, memberId, role: "lead" });
    await captureProjectMembershipChange(tx, memberId, memberId, projectId, null, "lead");
    await recordWorkspaceActivity(tx, memberId, "project", projectId, "created", {
      teamId: { previous: null, next: data.teamId },
    });
    return projectId;
  });
}
export async function setProjectTeam(
  actorId: string,
  projectId: string,
  teamId: string,
  participating: boolean,
) {
  z.string().uuid().parse(projectId);
  z.string().uuid().parse(teamId);
  z.boolean().parse(participating);
  await db.transaction(async (tx) => {
    if (!(await authorizeProjectMutation(tx, actorId, projectId, "edit_project")))
      throw new WorkspaceAccessError();
    const [target] = await tx.select({ id: team.id }).from(team).where(eq(team.id, teamId));
    if (!target) throw new WorkspaceAccessError();
    if (participating) {
      await addParticipation(tx, actorId, projectId, teamId);
      return;
    }
    const [record] = await tx.select().from(project).where(eq(project.id, projectId));
    const unavailable = () => new Error("Could not remove this vertical from the project.");
    if (record?.teamId === teamId) throw unavailable();
    const [dependent] = await tx
      .select({ id: projectTask.id })
      .from(projectTask)
      .where(and(eq(projectTask.projectId, projectId), eq(projectTask.teamId, teamId)))
      .limit(1);
    if (dependent) throw unavailable();
    const [removed] = await tx
      .delete(projectTeam)
      .where(and(eq(projectTeam.projectId, projectId), eq(projectTeam.teamId, teamId)))
      .returning();
    if (removed)
      await recordWorkspaceActivity(tx, actorId, "project", projectId, "vertical_removed", {
        teamId: { previous: teamId, next: null },
      });
  });
}
export async function setProjectMember(
  memberId: string,
  projectId: string,
  targetId: string,
  role: "lead" | "contributor" | "viewer" | "none",
) {
  z.string().uuid().parse(projectId);
  z.string().uuid().parse(targetId);
  z.enum(["lead", "contributor", "viewer", "none"]).parse(role);
  return db.transaction(async (tx) => {
    if (!(await authorizeProjectMutation(tx, memberId, projectId, "manage_members")))
      throw new WorkspaceAccessError();
    const [record] = await tx.select().from(project).where(eq(project.id, projectId)).for("update");
    if (!record) throw new WorkspaceAccessError();
    const [target] = await tx
      .select({ id: member.personId, archivedAt: member.archivedAt })
      .from(member)
      .where(eq(member.personId, targetId))
      .for("share");
    if (!target || (target.archivedAt && role !== "none")) throw new WorkspaceAccessError();
    const [existing] = await tx
      .select()
      .from(projectMembership)
      .where(
        and(eq(projectMembership.projectId, projectId), eq(projectMembership.memberId, targetId)),
      );

    if (existing?.role === "lead" && role !== "lead" && !target.archivedAt) {
      const leads = await tx
        .select()
        .from(projectMembership)
        .innerJoin(member, eq(member.personId, projectMembership.memberId))
        .where(
          and(
            eq(projectMembership.projectId, projectId),
            eq(projectMembership.role, "lead"),
            isNull(member.archivedAt),
          ),
        );
      if (leads.length <= 1)
        throw new Error("Assign another project lead before removing the last lead.");
    }
    if (role === "none")
      await tx
        .delete(projectMembership)
        .where(
          and(eq(projectMembership.projectId, projectId), eq(projectMembership.memberId, targetId)),
        );
    else
      await tx
        .insert(projectMembership)
        .values({ projectId, memberId: targetId, role })
        .onConflictDoUpdate({
          target: [projectMembership.projectId, projectMembership.memberId],
          set: { role },
        });
    await captureProjectMembershipChange(
      tx,
      memberId,
      targetId,
      projectId,
      existing?.role ?? null,
      role === "none" ? null : role,
    );
    if (role === "none" || role === "viewer") {
      const cleared = await tx
        .update(projectTask)
        .set({
          assigneeId: null,
          updatedAt: sql`greatest(clock_timestamp(), ${projectTask.updatedAt} + interval '1 millisecond')`,
        })
        .where(and(eq(projectTask.projectId, projectId), eq(projectTask.assigneeId, targetId)))
        .returning({ id: projectTask.id });
      for (const task of cleared)
        await recordWorkspaceActivity(tx, memberId, "task", task.id, "assignee_cleared", {
          assigneeId: { previous: targetId, next: null },
        });
    }
    if ((existing?.role ?? "none") !== role)
      await recordWorkspaceActivity(tx, memberId, "project", projectId, "member_role_changed", {
        memberId: { previous: targetId, next: targetId },
        role: { previous: existing?.role ?? null, next: role === "none" ? null : role },
      });
  });
}
export async function archiveProject(memberId: string, id: string) {
  z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    if (!(await authorizeProjectMutation(tx, memberId, id, "edit_project")))
      throw new WorkspaceAccessError();
    await tx
      .update(project)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(project.id, id));
  });
}
/** Project-linked tasks only. Assigned work and cross-vertical lists use `lib/tasks/service`. */
export async function listTasks(memberId: string, filters: { projectId?: string } = {}) {
  const p = await principalFor(memberId);
  return db
    .select({
      task: projectTask,
      projectName: project.name,
      teamName: team.name,
      assigneeName: member.displayName,
      projectRole: projectMembership.role,
      sourceVisible: taskSourceVisible(p),
    })
    .from(projectTask)
    .innerJoin(project, eq(project.id, projectTask.projectId))
    .innerJoin(team, eq(team.id, projectTask.teamId))
    .leftJoin(member, eq(member.personId, projectTask.assigneeId))
    .leftJoin(
      projectMembership,
      and(eq(projectMembership.projectId, project.id), eq(projectMembership.memberId, memberId)),
    )
    .where(
      and(
        scopeReadableProjectTasks(p),
        filters.projectId ? eq(project.id, filters.projectId) : undefined,
      ),
    )
    .orderBy(sql`${projectTask.dueDate} NULLS LAST`, asc(projectTask.title))
    .then((rows) =>
      rows.map((row) => ({
        ...redactTaskProvenance(row.task, row.sourceVisible),
        projectName: row.projectName,
        teamName: row.teamName,
        assigneeName: row.assigneeName,
        canEdit: canEditProjectTasks(p, row.projectRole),
      })),
    );
}
/** Canonical task writes retain project authority; team-only tasks use the existing lead/admin content boundary. */
async function authorizeTaskWrite(
  tx: PolicyTransaction,
  actorId: string,
  task: { projectId: string | null; teamId: string; boardVisibility?: string | null },
) {
  const p = await principalFor(actorId, tx);
  // Restricted board work is invisible, and therefore unwritable, without board read authority.
  if (
    task.boardVisibility === "restricted" &&
    !canReadBoardMeetings(p, await getOperationsRole(actorId, tx))
  )
    throw new WorkspaceAccessError();
  if (task.projectId) {
    if (!(await authorizeProjectMutation(tx, actorId, task.projectId, "edit_tasks")))
      throw new WorkspaceAccessError();
  } else if (
    p.orgPermission !== "administrator" &&
    (await getTeamRole(actorId, task.teamId, tx)) !== "lead"
  ) {
    throw new WorkspaceAccessError();
  }
}
/** An unlocked rejection filter. The locked writer still rechecks authority and scope. */
async function writableTaskSnapshot(tx: PolicyTransaction, actorId: string, id: string) {
  const p = await principalFor(actorId, tx);
  const task = await findReadableTask(tx, p, id);
  if (!task) throw new WorkspaceAccessError();
  const canWrite = task.projectId
    ? canEditProjectTasks(p, await getProjectRole(actorId, task.projectId, tx))
    : p.orgPermission === "administrator" ||
      (await getTeamRole(actorId, task.teamId, tx)) === "lead";
  if (!canWrite) throw new WorkspaceAccessError();
  return task;
}

/** Serialize project mutations before locking members/tasks, including cross-project moves. */
export async function lockTaskScope(
  tx: PolicyTransaction,
  actorId: string,
  projectIds: (string | null | undefined)[],
  assigneeId?: string | null,
) {
  const ids = [...new Set(projectIds.filter((id): id is string => Boolean(id)))].sort();
  for (const id of ids)
    await tx.select({ id: project.id }).from(project).where(eq(project.id, id)).for("update");
  await tx
    .select({ id: member.personId })
    .from(member)
    .where(
      inArray(member.personId, [...new Set([actorId, ...(assigneeId ? [assigneeId] : [])])].sort()),
    )
    .orderBy(asc(member.personId))
    .for("share");
}
export class TaskConflictError extends Error {
  constructor() {
    super("Task changed. Refresh the board and try again.");
  }
}
export async function saveTask(memberId: string, input: unknown, id?: string) {
  const { expectedUpdatedAt, confirmAudience, ...data } = taskInput.parse(input);
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    const snapshot = id ? await writableTaskSnapshot(tx, memberId, id) : null;
    if (data.projectId && data.projectId !== snapshot?.projectId) {
      const principal = await principalFor(memberId, tx);
      const [destination] = await tx
        .select({ id: project.id })
        .from(project)
        .where(and(eq(project.id, data.projectId), isNull(project.archivedAt)));
      if (
        !destination ||
        !canEditProjectTasks(principal, await getProjectRole(memberId, data.projectId, tx))
      )
        throw new WorkspaceAccessError();
    }
    await lockTaskScope(tx, memberId, [snapshot?.projectId, data.projectId], data.assigneeId);
    const p = await principalFor(memberId, tx);
    const [old] = id
      ? await tx
          .select()
          .from(projectTask)
          .where(and(eq(projectTask.id, id), isNull(projectTask.archivedAt)))
          .for("update")
      : [];
    if (id && !old) throw new WorkspaceAccessError();
    if (old) {
      if (old.projectId !== snapshot?.projectId || old.teamId !== snapshot?.teamId)
        throw new WorkspaceAccessError();
      await authorizeTaskWrite(tx, memberId, old);
      if (expectedUpdatedAt && old.updatedAt.toISOString() !== expectedUpdatedAt)
        throw new TaskConflictError();
    }
    const [linkedProject] = data.projectId
      ? await tx.select().from(project).where(eq(project.id, data.projectId))
      : [];
    if (data.projectId && (!linkedProject || linkedProject.archivedAt))
      throw new WorkspaceAccessError();
    const teamId = data.teamId ?? old?.teamId ?? linkedProject?.teamId;
    if (!teamId) throw new WorkspaceAccessError();
    const [targetTeam] = await tx.select({ id: team.id }).from(team).where(eq(team.id, teamId));
    if (!targetTeam) throw new WorkspaceAccessError();
    if (old) {
      // Legacy team-only tasks keep their existing immutable owning scope.
      if (!old.projectId && !data.projectId && old.teamId !== teamId)
        throw new WorkspaceAccessError();
    }
    await authorizeTaskWrite(tx, memberId, { projectId: data.projectId, teamId });
    const audienceChanged =
      old?.boardVisibility === "published" &&
      (old.projectId !== data.projectId || old.teamId !== teamId);
    if (audienceChanged && (!expectedUpdatedAt || confirmAudience !== "on"))
      throw new Error("Confirm the new task audience before changing its project or vertical.");
    if (data.projectId) {
      const [participation] = await tx
        .select()
        .from(projectTeam)
        .where(and(eq(projectTeam.projectId, data.projectId), eq(projectTeam.teamId, teamId)));
      if (!participation) throw new Error("Choose a participating vertical for this project task.");
    }
    if (data.assigneeId) {
      await principalFor(data.assigneeId, tx);
      if (data.projectId) {
        const role = await getProjectRole(data.assigneeId, data.projectId, tx);
        if (role !== "lead" && role !== "contributor")
          throw new Error("Assign tasks only to active project leads or contributors.");
      } else if (!(await getTeamRole(data.assigneeId, teamId, tx)))
        throw new Error("Assign tasks only to current team members.");
    }
    // Task edits preserve the stored source, including when the projection redacted it.
    if (old && data.meetingId && data.meetingId !== old.meetingId) throw new WorkspaceAccessError();
    const meetingId = old ? old.meetingId : data.meetingId;
    const boardVisibility = old ? old.boardVisibility : null;
    let createdFromBoard = false;
    if (meetingId && !old) {
      const [meeting] = await tx
        .select()
        .from(workspaceMeeting)
        .where(and(eq(workspaceMeeting.id, meetingId), isNull(workspaceMeeting.archivedAt)))
        .for("share");
      if (!meeting) throw new WorkspaceAccessError();
      if (meeting.kind === "board") {
        // Board action items are created only from the meeting, by its managers, and start restricted.
        if (!canCreateBoardTasks(p)) throw new WorkspaceAccessError();
        createdFromBoard = true;
      } else if (
        !meeting.teamId ||
        meeting.teamId !== teamId ||
        !canReadTeam(p, await getTeamRole(memberId, meeting.teamId, tx))
      )
        throw new WorkspaceAccessError();
    }
    const visibility = createdFromBoard ? ("restricted" as const) : boardVisibility;
    if (visibility === "restricted" && data.assigneeId) {
      const [eligible] = await tx
        .select({ id: member.personId })
        .from(member)
        .where(and(eq(member.personId, data.assigneeId), boardReaderMembersScope()));
      if (!eligible)
        throw new Error(
          "Assign restricted board action items only to board members. Publish the task to assign it more widely.",
        );
    }
    if (old?.projectId && old.projectId !== data.projectId) {
      const removed = await tx
        .delete(projectMilestoneTask)
        .where(
          and(
            eq(projectMilestoneTask.projectId, old.projectId),
            eq(projectMilestoneTask.taskId, old.id),
          ),
        )
        .returning({ milestoneId: projectMilestoneTask.milestoneId });
      for (const { milestoneId } of removed) {
        await recordWorkspaceActivity(
          tx,
          memberId,
          "project",
          old.projectId,
          "milestone_task_unlinked",
          {
            milestoneId: { previous: milestoneId, next: milestoneId },
            taskId: { previous: old.id, next: null },
          },
        );
      }
    }
    const values = { ...data, meetingId, teamId };
    let taskId = id;
    if (id)
      await tx
        .update(projectTask)
        .set({
          ...values,
          updatedAt: sql`greatest(clock_timestamp(), ${projectTask.updatedAt} + interval '1 millisecond')`,
        })
        .where(eq(projectTask.id, id));
    else {
      const [created] = await tx
        .insert(projectTask)
        .values({ ...values, boardVisibility: visibility, createdBy: memberId })
        .returning();
      taskId = required(created).id;
    }
    if (createdFromBoard && meetingId)
      // Provenance is audited under the confidential meeting subject, never in the task's own trail.
      await recordWorkspaceActivity(tx, memberId, "meeting", meetingId, "action_item_created", {
        taskId: { previous: null, next: required(taskId) },
        boardVisibility: { previous: null, next: "restricted" },
      });
    const changes: Record<string, { previous: string | null; next: string | null }> = {};
    for (const key of ["teamId", "projectId", "assigneeId"] as const)
      if ((old?.[key] ?? null) !== values[key])
        changes[key] = { previous: old?.[key] ?? null, next: values[key] };
    await recordWorkspaceActivity(
      tx,
      memberId,
      "task",
      required(taskId),
      old ? "ownership_changed" : "created",
      changes,
    );
    if (old && old.status !== data.status)
      await recordWorkspaceActivity(tx, memberId, "task", old.id, "status_changed", {
        status: { previous: old.status, next: data.status },
      });
    if (old) {
      // Named only: titles and descriptions are private text.
      const edited = (["title", "description", "priority", "dueDate"] as const).filter(
        (key) => old[key] !== data[key],
      );
      await recordWorkspaceActivity(tx, memberId, "task", old.id, "updated", {}, edited);
    }
    if (audienceChanged && old.meetingId)
      await recordWorkspaceActivity(
        tx,
        memberId,
        "meeting",
        old.meetingId,
        "task_audience_changed",
        {
          taskId: { previous: old.id, next: old.id },
          projectId: { previous: old.projectId, next: data.projectId },
          teamId: { previous: old.teamId, next: teamId },
        },
      );
    return required(taskId);
  });
}
/** Project-first locked task load with live write authorization. Shared by task-level commands. */
export async function lockedTask(tx: PolicyTransaction, actorId: string, id: string) {
  const snapshot = await writableTaskSnapshot(tx, actorId, id);
  await lockTaskScope(tx, actorId, [snapshot.projectId]);
  const [target] = await tx
    .select()
    .from(projectTask)
    .where(and(eq(projectTask.id, id), isNull(projectTask.archivedAt)))
    .for("update");
  if (!target || target.projectId !== snapshot.projectId || target.teamId !== snapshot.teamId)
    throw new WorkspaceAccessError();
  await authorizeTaskWrite(tx, actorId, target);
  return target;
}
export async function setTaskStatus(
  memberId: string,
  id: string,
  status: string,
  expectedStatus?: string,
) {
  z.string().uuid().parse(id);
  const parsed = z.enum(["todo", "in_progress", "in_review", "blocked", "done"]).parse(status);
  await db.transaction(async (tx) => {
    const target = await lockedTask(tx, memberId, id);
    if (expectedStatus !== undefined && target.status !== expectedStatus)
      throw new TaskConflictError();
    await tx
      .update(projectTask)
      .set({
        status: parsed,
        updatedAt: sql`greatest(clock_timestamp(), ${projectTask.updatedAt} + interval '1 millisecond')`,
      })
      .where(eq(projectTask.id, id));
    if (target.status !== parsed)
      await recordWorkspaceActivity(tx, memberId, "task", id, "status_changed", {
        status: { previous: target.status, next: parsed },
      });
  });
}
export async function archiveTask(memberId: string, id: string) {
  z.string().uuid().parse(id);
  await db.transaction(async (tx) => {
    const target = await lockedTask(tx, memberId, id);
    await tx
      .update(projectTask)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(projectTask.id, id));
    if (target.boardVisibility)
      await recordWorkspaceActivity(tx, memberId, "task", id, "archived", {
        archived: { previous: null, next: "true" },
      });
  });
}
export const contentTables = {
  event: workspaceEvent,
  meeting: workspaceMeeting,
  document: workspaceDocument,
};
export type ContentKind = keyof typeof contentTables;
export async function canCreateTeamContent(memberId: string, teamId: string) {
  const p = await principalFor(memberId);
  return p.orgPermission !== "member" || (await getTeamRole(memberId, teamId)) === "lead";
}
export async function canEditTeamContent(
  memberId: string,
  record: { teamId: string; createdBy: string; archivedAt: Date | null },
) {
  const p = await principalFor(memberId);
  const role = await getTeamRole(memberId, record.teamId);
  return (
    !record.archivedAt &&
    canReadTeam(p, role) &&
    (p.orgPermission === "administrator" || record.createdBy === memberId || role === "lead")
  );
}
export async function listEvents(memberId: string) {
  const p = await principalFor(memberId);
  return db
    .select({ record: workspaceEvent, teamName: team.name })
    .from(workspaceEvent)
    .innerJoin(team, eq(team.id, workspaceEvent.teamId))
    .where(and(readableTeamScope(p, workspaceEvent.teamId), isNull(workspaceEvent.archivedAt)))
    .orderBy(asc(workspaceEvent.startsAt));
}
/** Vertical meetings keep team scope; board meetings appear only to board readers. */
export async function listMeetings(memberId: string) {
  const p = await principalFor(memberId);
  return db
    .select({ record: workspaceMeeting, teamName: team.name })
    .from(workspaceMeeting)
    .leftJoin(team, eq(team.id, workspaceMeeting.teamId))
    .where(and(scopeReadableMeetings(p), isNull(workspaceMeeting.archivedAt)))
    .orderBy(desc(workspaceMeeting.heldAt));
}
export async function listDocuments(memberId: string) {
  const p = await principalFor(memberId);
  return db
    .select({ record: workspaceDocument, teamName: team.name, ownerName: member.displayName })
    .from(workspaceDocument)
    .innerJoin(team, eq(team.id, workspaceDocument.teamId))
    .innerJoin(member, eq(member.personId, workspaceDocument.createdBy))
    .where(
      and(readableTeamScope(p, workspaceDocument.teamId), isNull(workspaceDocument.archivedAt)),
    )
    .orderBy(desc(workspaceDocument.updatedAt));
}
export async function getContent(memberId: string, kind: ContentKind, id: string) {
  z.string().uuid().parse(id);
  const p = await principalFor(memberId);
  const table = contentTables[kind];
  const [record] = await db
    .select({
      id: table.id,
      teamId: table.teamId,
      createdBy: table.createdBy,
      archivedAt: table.archivedAt,
    })
    .from(table)
    .where(
      and(
        eq(table.id, id),
        readableTeamScope(p, table.teamId),
        // Board meetings have their own service and authority; never reach them through team content.
        kind === "meeting" ? eq(workspaceMeeting.kind, "vertical") : undefined,
      ),
    );
  if (!record?.teamId) throw new WorkspaceAccessError();
  const teamId = record.teamId;
  const [teamRecord] = await db.select({ name: team.name }).from(team).where(eq(team.id, teamId));
  const [owner] = await db
    .select({ name: member.displayName })
    .from(member)
    .where(eq(member.personId, record.createdBy));
  const canEdit = await canEditTeamContent(memberId, { ...record, teamId });
  if (kind === "event") {
    const [data] = await db.select().from(workspaceEvent).where(eq(workspaceEvent.id, id));
    return {
      kind,
      record: required(data),
      teamName: teamRecord?.name ?? "Team unavailable",
      ownerName: owner?.name,
      canEdit,
    } as const;
  }
  if (kind === "meeting") {
    const [data] = await db.select().from(workspaceMeeting).where(eq(workspaceMeeting.id, id));
    return {
      kind,
      record: required(data),
      teamName: teamRecord?.name ?? "Team unavailable",
      ownerName: owner?.name,
      canEdit,
    } as const;
  }
  const [data] = await db.select().from(workspaceDocument).where(eq(workspaceDocument.id, id));
  return {
    kind: "document",
    record: required(data),
    teamName: teamRecord?.name ?? "Team unavailable",
    ownerName: owner?.name,
    canEdit,
  } as const;
}
async function withContentWrite<T>(
  memberId: string,
  kind: ContentKind,
  teamId: string,
  id: string | undefined,
  write: (tx: PolicyTransaction) => Promise<T>,
) {
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    // Locks the actor's member row, so a concurrent demotion or archival waits for this write.
    const p = await resolvePrincipal(memberId, tx, true);
    if (!p) throw new WorkspaceAccessError();
    const role = await getTeamRole(memberId, teamId, tx);
    if (!canReadTeam(p, role)) throw new WorkspaceAccessError();
    const [targetTeam] = await tx.select({ id: team.id }).from(team).where(eq(team.id, teamId));
    if (!targetTeam) throw new WorkspaceAccessError();
    if (id) {
      const table = contentTables[kind];
      const [record] = await tx
        .select({ teamId: table.teamId, createdBy: table.createdBy })
        .from(table)
        .where(
          and(
            eq(table.id, id),
            isNull(table.archivedAt),
            kind === "meeting" ? eq(workspaceMeeting.kind, "vertical") : undefined,
          ),
        )
        .for("update");
      if (
        !record ||
        record.teamId !== teamId ||
        !(p.orgPermission === "administrator" || record.createdBy === memberId || role === "lead")
      )
        throw new WorkspaceAccessError();
    } else if (!(p.orgPermission !== "member" || role === "lead")) throw new WorkspaceAccessError();
    return write(tx);
  });
}
export async function saveEvent(memberId: string, input: unknown, id?: string) {
  const data = eventInput.parse(input);
  return withContentWrite(memberId, "event", data.teamId, id, async (tx) => {
    if (id) {
      await tx
        .update(workspaceEvent)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(workspaceEvent.id, id));
      return id;
    }
    const [row] = await tx
      .insert(workspaceEvent)
      .values({ ...data, createdBy: memberId })
      .returning();
    return required(row).id;
  });
}
export async function saveMeeting(memberId: string, input: unknown, id?: string) {
  const data = meetingInput.parse(input);
  return withContentWrite(memberId, "meeting", data.teamId, id, async (tx) => {
    if (id) {
      const [old] = await tx
        .select({ heldAt: workspaceMeeting.heldAt })
        .from(workspaceMeeting)
        .where(eq(workspaceMeeting.id, id));
      if (old && old.heldAt.getTime() !== data.heldAt.getTime())
        await assertReviewDateEditable(tx, id);
      await tx
        .update(workspaceMeeting)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(workspaceMeeting.id, id));
      return id;
    }
    const [row] = await tx
      .insert(workspaceMeeting)
      .values({ ...data, createdBy: memberId })
      .returning();
    return required(row).id;
  });
}
export async function saveDocument(memberId: string, input: unknown, id?: string) {
  const data = documentInput.parse(input);
  return withContentWrite(memberId, "document", data.teamId, id, async (tx) => {
    if (id) {
      await tx
        .update(workspaceDocument)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(workspaceDocument.id, id));
      return id;
    }
    const [row] = await tx
      .insert(workspaceDocument)
      .values({ ...data, createdBy: memberId })
      .returning();
    return required(row).id;
  });
}
export async function archiveContent(memberId: string, kind: ContentKind, id: string) {
  const content = await getContent(memberId, kind, id);
  const teamId = content.record.teamId;
  if (!teamId) throw new WorkspaceAccessError();
  return withContentWrite(memberId, kind, teamId, id, async (tx) => {
    await tx
      .update(contentTables[kind])
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(contentTables[kind].id, id));
  });
}
export async function listWritableTeams(memberId: string) {
  const teams = await listTeams(memberId);
  const allowed = await Promise.all(
    teams.map(async (team) => ({ team, write: await canCreateTeamContent(memberId, team.id) })),
  );
  return allowed.filter((item) => item.write).map((item) => item.team);
}

/** A task review is available only to the project’s managers, not every contributor. */
export async function approveTask(memberId: string, id: string) {
  z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    const task = await lockedTask(tx, memberId, id);
    if (
      !task ||
      task.status !== "in_review" ||
      !task.projectId ||
      !(await authorizeProjectMutation(tx, memberId, task.projectId, "edit_project"))
    )
      throw new WorkspaceAccessError();
    await tx
      .update(projectTask)
      .set({
        status: "done",
        updatedAt: sql`greatest(clock_timestamp(), ${projectTask.updatedAt} + interval '1 millisecond')`,
      })
      .where(eq(projectTask.id, id));
    if (task.boardVisibility)
      await recordWorkspaceActivity(tx, memberId, "task", id, "approved", {
        status: { previous: task.status, next: "done" },
      });
  });
}
