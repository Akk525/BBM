import { db } from "@/db/client";
import {
  member,
  project,
  projectMilestone,
  projectMilestoneTask,
  projectOutcome,
  projectTask,
  projectUpdate,
} from "@/db/schema";
import {
  type PolicyTransaction,
  authorizeProjectMutation,
  canEditProject,
  canPublishProjectUpdate,
  getProjectRole,
  resolvePrincipal,
  scopeReadableProjects,
} from "@/lib/authz/policy";
import { scopeReadableProjectTasks } from "@/lib/tasks/project-scope";
import { type SQLWrapper, and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { recordWorkspaceActivity } from "./audit";
import { projectExecutionCommand } from "./project-execution-validation";
import { WorkspaceAccessError } from "./service";

export class ProjectExecutionError extends Error {}

type MilestoneStatus = typeof projectMilestone.$inferSelect.status;

const transitions: Record<MilestoneStatus, readonly MilestoneStatus[]> = {
  planned: ["in_progress", "blocked", "completed", "cancelled"],
  in_progress: ["planned", "blocked", "completed", "cancelled"],
  blocked: ["planned", "in_progress", "completed", "cancelled"],
  completed: ["in_progress"],
  cancelled: ["planned"],
};

const milestoneOrder = [asc(projectMilestone.position), asc(projectMilestone.id)] as const;
function milestoneTaskEligible() {
  return sql`${projectTask.boardVisibility} is distinct from 'restricted'`;
}
const taskProjection = { id: projectTask.id, title: projectTask.title, status: projectTask.status };

function nextTimestamp(updatedAt: SQLWrapper) {
  return sql`greatest(statement_timestamp(), ${updatedAt} + interval '1 millisecond')`;
}

function checkVersion<T extends { updatedAt: Date }>(
  row: T | undefined,
  expectedUpdatedAt: string,
): asserts row is T {
  if (row?.updatedAt.toISOString() !== expectedUpdatedAt)
    throw new ProjectExecutionError("This record changed. Refresh the project and try again.");
}

function insertedId(rows: { id: string }[]) {
  const [row] = rows;
  if (!row) throw new Error("Project execution insert returned no record.");
  return row.id;
}

async function availableMilestone(tx: PolicyTransaction, projectId: string, id: string) {
  const [milestone] = await tx
    .select()
    .from(projectMilestone)
    .where(
      and(
        eq(projectMilestone.projectId, projectId),
        eq(projectMilestone.id, id),
        isNull(projectMilestone.archivedAt),
      ),
    );
  if (!milestone) throw new ProjectExecutionError("Milestone is unavailable.");
  return milestone;
}

export async function executeProjectCommand(actorId: string, raw: unknown) {
  const input = projectExecutionCommand.parse(raw);
  const { projectId } = input;
  return db.transaction(async (tx) => {
    const updateCommand = input.operation === "publish_update" || input.operation === "edit_update";
    if (
      !(await authorizeProjectMutation(
        tx,
        actorId,
        projectId,
        updateCommand ? "publish_update" : "edit_project",
      ))
    )
      throw new WorkspaceAccessError();

    function audit(
      verb: string,
      field: "milestoneId" | "updateId" | "outcomeId",
      id: string,
      changes: Record<string, { previous: string | null; next: string | null }> = {},
      created = false,
    ) {
      return recordWorkspaceActivity(tx, actorId, "project", projectId, verb, {
        [field]: { previous: created ? null : id, next: id },
        ...changes,
      });
    }

    switch (input.operation) {
      case "create_milestone": {
        const [rank] = await tx
          .select({ position: sql<number>`coalesce(max(${projectMilestone.position}), -1) + 1` })
          .from(projectMilestone)
          .where(eq(projectMilestone.projectId, projectId));
        const { title, description, targetDate } = input;
        const id = insertedId(
          await tx
            .insert(projectMilestone)
            .values({
              projectId,
              title,
              description,
              targetDate,
              position: rank?.position ?? 0,
              createdBy: actorId,
            })
            .returning({ id: projectMilestone.id }),
        );
        await audit(
          "milestone_created",
          "milestoneId",
          id,
          { status: { previous: null, next: "planned" } },
          true,
        );
        return id;
      }
      case "edit_milestone": {
        const { id, title, description, targetDate, status, expectedUpdatedAt } = input;
        const old = await availableMilestone(tx, projectId, id);
        checkVersion(old, expectedUpdatedAt);
        const changed = status !== old.status;
        if (changed && !transitions[old.status].includes(status))
          throw new ProjectExecutionError("Choose an available milestone status transition.");
        const now = nextTimestamp(projectMilestone.updatedAt);
        await tx
          .update(projectMilestone)
          .set({
            title,
            description,
            targetDate,
            status,
            updatedAt: now,
            completedAt: status === "completed" ? (changed ? now : old.completedAt) : null,
          })
          .where(eq(projectMilestone.id, id));
        await audit(
          "milestone_edited",
          "milestoneId",
          id,
          changed ? { status: { previous: old.status, next: status } } : {},
        );
        return id;
      }
      case "move_milestone": {
        const { id, direction, expectedUpdatedAt } = input;
        const active = await tx
          .select()
          .from(projectMilestone)
          .where(
            and(eq(projectMilestone.projectId, projectId), isNull(projectMilestone.archivedAt)),
          )
          .orderBy(...milestoneOrder);
        const index = active.findIndex((row) => row.id === id);
        const current = active[index];
        checkVersion(current, expectedUpdatedAt);
        const neighbor = active[index + (direction === "up" ? -1 : 1)];
        if (!neighbor)
          throw new ProjectExecutionError("Milestone is already at the end of this direction.");
        for (const [row, position] of [
          [current, neighbor.position],
          [neighbor, current.position],
        ] as const) {
          await tx
            .update(projectMilestone)
            .set({ position, updatedAt: nextTimestamp(projectMilestone.updatedAt) })
            .where(eq(projectMilestone.id, row.id));
          await audit("milestone_reordered", "milestoneId", row.id, {
            position: { previous: String(row.position), next: String(position) },
          });
        }
        return id;
      }
      case "archive_milestone": {
        const { id, expectedUpdatedAt } = input;
        checkVersion(await availableMilestone(tx, projectId, id), expectedUpdatedAt);
        const now = nextTimestamp(projectMilestone.updatedAt);
        await tx
          .update(projectMilestone)
          .set({ archivedAt: now, updatedAt: now })
          .where(eq(projectMilestone.id, id));
        await audit("milestone_archived", "milestoneId", id);
        return id;
      }
      case "link_task":
      case "unlink_task": {
        const { id, taskId } = input;
        await availableMilestone(tx, projectId, id);
        const principal = await resolvePrincipal(actorId, tx);
        if (!principal) throw new WorkspaceAccessError();
        const [task] = await tx
          .select({ id: projectTask.id })
          .from(projectTask)
          .innerJoin(project, eq(project.id, projectTask.projectId))
          .where(
            and(
              eq(project.id, projectId),
              eq(projectTask.id, taskId),
              scopeReadableProjectTasks(principal),
              milestoneTaskEligible(),
            ),
          )
          .for("share", { of: projectTask });
        if (!task) throw new ProjectExecutionError("Task is unavailable for this project.");
        const linking = input.operation === "link_task";
        const rows = linking
          ? await tx
              .insert(projectMilestoneTask)
              .values({ projectId, milestoneId: id, taskId, createdBy: actorId })
              .onConflictDoNothing()
              .returning({ taskId: projectMilestoneTask.taskId })
          : await tx
              .delete(projectMilestoneTask)
              .where(
                and(
                  eq(projectMilestoneTask.projectId, projectId),
                  eq(projectMilestoneTask.milestoneId, id),
                  eq(projectMilestoneTask.taskId, taskId),
                ),
              )
              .returning({ taskId: projectMilestoneTask.taskId });
        if (!rows.length)
          throw new ProjectExecutionError(
            linking ? "Task is already linked to this milestone." : "Task link is unavailable.",
          );
        await audit(
          linking ? "milestone_task_linked" : "milestone_task_unlinked",
          "milestoneId",
          id,
          {
            taskId: { previous: linking ? null : taskId, next: linking ? taskId : null },
          },
        );
        return id;
      }
      case "publish_update":
      case "edit_update": {
        const { summary, blockers, nextSteps, periodStart, periodEnd } = input;
        const values = { summary, blockers, nextSteps, periodStart, periodEnd };
        if (input.operation === "publish_update") {
          const id = insertedId(
            await tx
              .insert(projectUpdate)
              .values({
                ...values,
                projectId,
                authorId: actorId,
                reportedAt: sql`statement_timestamp()`,
              })
              .returning({ id: projectUpdate.id }),
          );
          await audit("update_published", "updateId", id, {}, true);
          return id;
        }
        const { id, expectedUpdatedAt } = input;
        const where = and(eq(projectUpdate.projectId, projectId), eq(projectUpdate.id, id));
        const [old] = await tx.select().from(projectUpdate).where(where);
        if (
          !old ||
          (old.authorId !== actorId &&
            !(await authorizeProjectMutation(tx, actorId, projectId, "edit_project")))
        )
          throw new WorkspaceAccessError();
        checkVersion(old, expectedUpdatedAt);
        await tx
          .update(projectUpdate)
          .set({ ...values, updatedAt: nextTimestamp(projectUpdate.updatedAt) })
          .where(where);
        await audit("update_edited", "updateId", id);
        return id;
      }
      case "record_outcome":
      case "edit_outcome": {
        const { category, description, outcomeDate, evidenceUrl } = input;
        const values = { category, description, outcomeDate, evidenceUrl };
        if (input.operation === "record_outcome") {
          const id = insertedId(
            await tx
              .insert(projectOutcome)
              .values({ ...values, projectId, recordedBy: actorId })
              .returning({ id: projectOutcome.id }),
          );
          await audit(
            "outcome_recorded",
            "outcomeId",
            id,
            { category: { previous: null, next: category } },
            true,
          );
          return id;
        }
        const { id, expectedUpdatedAt } = input;
        const where = and(eq(projectOutcome.projectId, projectId), eq(projectOutcome.id, id));
        const [old] = await tx.select().from(projectOutcome).where(where);
        checkVersion(old, expectedUpdatedAt);
        await tx
          .update(projectOutcome)
          .set({ ...values, updatedAt: nextTimestamp(projectOutcome.updatedAt) })
          .where(where);
        await audit("outcome_edited", "outcomeId", id, {
          category: { previous: old.category, next: category },
        });
        return id;
      }
    }
  });
}

export async function getProjectExecution(actorId: string, projectId: string) {
  z.string().uuid().parse(projectId);
  return db.transaction(
    async (tx) => {
      const principal = await resolvePrincipal(actorId, tx);
      if (!principal) throw new WorkspaceAccessError();
      const [visible] = await tx
        .select({ archivedAt: project.archivedAt })
        .from(project)
        .where(and(eq(project.id, projectId), scopeReadableProjects(principal)));
      if (!visible) throw new WorkspaceAccessError();
      const role = await getProjectRole(actorId, projectId, tx);
      const canManage = !visible.archivedAt && canEditProject(principal, role);
      const canPublish = !visible.archivedAt && canPublishProjectUpdate(principal, role);
      const milestones = await tx
        .select()
        .from(projectMilestone)
        .where(eq(projectMilestone.projectId, projectId))
        .orderBy(...milestoneOrder);
      const updates = await tx
        .select({ record: projectUpdate, authorName: member.displayName })
        .from(projectUpdate)
        .innerJoin(member, eq(member.personId, projectUpdate.authorId))
        .where(eq(projectUpdate.projectId, projectId))
        .orderBy(desc(projectUpdate.reportedAt), desc(projectUpdate.id));
      const outcomes = await tx
        .select({ record: projectOutcome, recorderName: member.displayName })
        .from(projectOutcome)
        .innerJoin(member, eq(member.personId, projectOutcome.recordedBy))
        .where(eq(projectOutcome.projectId, projectId))
        .orderBy(desc(projectOutcome.outcomeDate), desc(projectOutcome.id));

      const taskScope = and(
        eq(project.id, projectId),
        scopeReadableProjectTasks(principal),
        milestoneTaskEligible(),
      );
      const links = await tx
        .select({ milestoneId: projectMilestoneTask.milestoneId, task: taskProjection })
        .from(projectMilestoneTask)
        .innerJoin(
          projectTask,
          and(
            eq(projectTask.id, projectMilestoneTask.taskId),
            eq(projectTask.projectId, projectMilestoneTask.projectId),
          ),
        )
        .innerJoin(project, eq(project.id, projectTask.projectId))
        .where(taskScope)
        .orderBy(asc(projectTask.title), asc(projectTask.id));
      const linked = new Map<string, (typeof links)[number]["task"][]>();
      for (const { milestoneId, task } of links) {
        const tasks = linked.get(milestoneId);
        if (tasks) tasks.push(task);
        else linked.set(milestoneId, [task]);
      }
      const taskChoices = canManage
        ? await tx
            .select(taskProjection)
            .from(projectTask)
            .innerJoin(project, eq(project.id, projectTask.projectId))
            .where(taskScope)
            .orderBy(asc(projectTask.title), asc(projectTask.id))
        : [];
      return {
        canManage,
        canPublish,
        taskChoices,
        milestones: milestones.map((row) => ({
          ...row,
          tasks: linked.get(row.id) ?? [],
          statuses: [row.status, ...transitions[row.status]],
        })),
        updates: updates.map(({ record, authorName }) => ({
          ...record,
          authorName,
          canEdit: canManage || (canPublish && record.authorId === actorId),
        })),
        outcomes: outcomes.map(({ record, recorderName }) => ({ ...record, recorderName })),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export type ProjectExecution = Awaited<ReturnType<typeof getProjectExecution>>;

/** Milestones, in order, of every active project the reader can open. For progress blocks in lists. */
export async function listMilestoneProgress(actorId: string) {
  const principal = await resolvePrincipal(actorId);
  if (!principal) throw new WorkspaceAccessError();
  const rows = await db
    .select({
      projectId: projectMilestone.projectId,
      title: projectMilestone.title,
      status: projectMilestone.status,
      targetDate: projectMilestone.targetDate,
    })
    .from(projectMilestone)
    .innerJoin(project, eq(project.id, projectMilestone.projectId))
    .where(
      and(
        isNull(projectMilestone.archivedAt),
        isNull(project.archivedAt),
        scopeReadableProjects(principal),
      ),
    )
    .orderBy(...milestoneOrder);
  const byProject = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byProject.get(row.projectId);
    if (list) list.push(row);
    else byProject.set(row.projectId, [row]);
  }
  return byProject;
}
