import { db } from "@/db/client";
import {
  meetingTaskReview,
  member,
  project,
  projectTask,
  team,
  workspaceDecision,
  workspaceMeeting,
  workspaceMeetingAttendee,
  workspaceMeetingProject,
  workspaceMeetingTeam,
} from "@/db/schema";
import {
  authorizeMeetingMutation,
  boardReaderMembersScope,
  canCreateBoardTasks,
  canManageBoardMeetings,
  canManageMeeting,
  canPublishBoardTasks,
  getReadableMeetingScope,
  scopeReadableMeetings,
} from "@/lib/authz/board";
import {
  type PolicyTransaction,
  type Principal,
  getOperationsRole,
  getTeamRole,
  resolvePrincipal,
  scopeReadableProjects,
} from "@/lib/authz/policy";
import {
  findReadableTask,
  listMeetingTasks,
  listReadableTasks,
  listReviewedTasks,
} from "@/lib/tasks/service";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import {
  WorkspaceAccessError,
  archiveContent,
  listProjects,
  lockTaskScope,
  lockedTask,
  readableTeamScope,
} from "@/lib/workspace/service";
import {
  attendanceInput,
  boardMeetingInput,
  decisionInput,
  meetingContextInput,
  publishTaskInput,
  taskReviewInput,
} from "@/lib/workspace/validation";
import { and, asc, desc, eq, exists, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { assertReviewDateEditable } from "./review-integrity";

/** Safe, user-presentable domain rule violations (no confidential content). */
export class MeetingRuleError extends Error {}

type Change = Record<string, { previous: string | null; next: string | null }>;

async function principalFor(actorId: string, database: typeof db | PolicyTransaction = db) {
  const principal = await resolvePrincipal(actorId, database);
  if (!principal) throw new WorkspaceAccessError();
  return principal;
}

function changedFields<T extends Record<string, unknown>>(
  previous: T | undefined,
  next: Partial<T>,
  keys: (keyof T & string)[],
) {
  return keys.filter((key) => String(previous?.[key] ?? "") !== String(next[key] ?? ""));
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

/** Directory rows are scoped in SQL before counting. Counts include only readable children. */
export async function listMeetingDirectory(actorId: string) {
  return db.transaction(
    async (tx) => {
      const p = await principalFor(actorId, tx);
      return tx
        .select({
          id: workspaceMeeting.id,
          kind: workspaceMeeting.kind,
          title: workspaceMeeting.title,
          heldAt: workspaceMeeting.heldAt,
          status: workspaceMeeting.status,
          teamId: workspaceMeeting.teamId,
          teamName: team.name,
          search: sql<string>`${workspaceMeeting.title} || ' ' || ${workspaceMeeting.agenda} || ' ' || ${workspaceMeeting.notes}`,
          decisionCount: sql<number>`(select count(*)::int from workspace_decision d where d.meeting_id = ${workspaceMeeting.id} and d.archived_at is null)`,
          attendeeCount: sql<number>`(select count(*)::int from workspace_meeting_attendee a where a.meeting_id = ${workspaceMeeting.id} and a.status in ('present', 'remote'))`,
        })
        .from(workspaceMeeting)
        .leftJoin(team, eq(team.id, workspaceMeeting.teamId))
        .where(and(scopeReadableMeetings(p), isNull(workspaceMeeting.archivedAt)))
        .orderBy(desc(workspaceMeeting.heldAt));
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

const supersedingDecision = alias(workspaceDecision, "superseding_decision");
const decisionTeam = alias(team, "decision_team");
const previousDecision = alias(workspaceDecision, "previous_decision");

/** Decision register: decisions inherit the confidentiality of their originating meeting. */
export async function listDecisions(
  actorId: string,
  meetingId?: string,
  database?: PolicyTransaction,
): Promise<Awaited<ReturnType<typeof queryDecisions>>> {
  if (database) return queryDecisions(actorId, meetingId, database);
  return db.transaction((tx) => queryDecisions(actorId, meetingId, tx), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
}

async function queryDecisions(
  actorId: string,
  meetingId: string | undefined,
  database: PolicyTransaction,
) {
  const p = await principalFor(actorId, database);
  if (meetingId) z.string().uuid().parse(meetingId);
  const rows = await database
    .select({
      record: workspaceDecision,
      meetingTitle: workspaceMeeting.title,
      meetingKind: workspaceMeeting.kind,
      meetingHeldAt: workspaceMeeting.heldAt,
      teamId: workspaceMeeting.teamId,
      teamName: team.name,
      responsibleTeamName: decisionTeam.name,
      supersededById: supersedingDecision.id,
      supersedingMeetingId: supersedingDecision.meetingId,
      previousMeetingId: previousDecision.meetingId,
      responsibleTeamId: decisionTeam.id,
    })
    .from(workspaceDecision)
    .innerJoin(workspaceMeeting, eq(workspaceMeeting.id, workspaceDecision.meetingId))
    .leftJoin(team, eq(team.id, workspaceMeeting.teamId))
    .leftJoin(
      decisionTeam,
      and(eq(decisionTeam.id, workspaceDecision.teamId), readableTeamScope(p, decisionTeam.id)),
    )
    .leftJoin(previousDecision, eq(previousDecision.id, workspaceDecision.supersedesDecisionId))
    .leftJoin(
      supersedingDecision,
      eq(supersedingDecision.supersedesDecisionId, workspaceDecision.id),
    )
    .where(
      and(
        scopeReadableMeetings(p),
        meetingId ? eq(workspaceMeeting.id, meetingId) : isNull(workspaceMeeting.archivedAt),
        meetingId ? undefined : isNull(workspaceDecision.archivedAt),
      ),
    )
    .orderBy(desc(workspaceDecision.createdAt), asc(workspaceDecision.id));
  // Related projects are resolved independently: no name or ID unless the viewer can read it.
  const projectIds = [
    ...new Set(rows.map((row) => row.record.projectId).filter((id): id is string => !!id)),
  ];
  const readable = projectIds.length
    ? await database
        .select({ id: project.id, name: project.name })
        .from(project)
        .where(and(inArray(project.id, projectIds), scopeReadableProjects(p)))
    : [];
  const names = new Map(readable.map((row) => [row.id, row.name]));
  return rows.map((row) => ({
    ...row,
    record: {
      ...row.record,
      teamId: row.responsibleTeamId,
      projectId:
        row.record.projectId && names.has(row.record.projectId) ? row.record.projectId : null,
    },
    projectName: row.record.projectId ? (names.get(row.record.projectId) ?? null) : null,
    projectRestricted: Boolean(row.record.projectId && !names.has(row.record.projectId)),
    decidedOn: row.record.decidedOn,
    superseded: Boolean(row.supersededById),
  }));
}

export type TaskCategory = "overdue" | "blocked" | "outstanding" | "completed";
export function carryoverCategory(
  task: { status: string; dueDate: string | null },
  today: string,
): TaskCategory {
  if (task.status === "done") return "completed";
  if (task.dueDate && task.dueDate < today) return "overdue";
  if (task.status === "blocked") return "blocked";
  return "outstanding";
}

/** The selector and the locked write use the same prior-meeting evidence. */
function carryoverScope(p: Principal, meeting: { id: string; heldAt: Date }) {
  return and(
    sql`${projectTask.meetingId} is distinct from ${meeting.id}::uuid`,
    // A future origin cannot become a carryover through an earlier review.
    sql`not exists (select 1 from workspace_meeting origin
      where origin.id = ${projectTask.meetingId} and origin.held_at >= ${meeting.heldAt.toISOString()}::timestamptz)`,
    or(
      exists(
        db
          .select({ id: workspaceMeeting.id })
          .from(workspaceMeeting)
          .where(
            and(
              eq(workspaceMeeting.id, projectTask.meetingId),
              lt(workspaceMeeting.heldAt, meeting.heldAt),
              scopeReadableMeetings(p),
            ),
          ),
      ),
      exists(
        db
          .select({ id: meetingTaskReview.taskId })
          .from(meetingTaskReview)
          .innerJoin(workspaceMeeting, eq(workspaceMeeting.id, meetingTaskReview.meetingId))
          .where(
            and(
              eq(meetingTaskReview.taskId, projectTask.id),
              lt(workspaceMeeting.heldAt, meeting.heldAt),
              scopeReadableMeetings(p),
            ),
          ),
      ),
    ),
  );
}

/** Everything needed to run a meeting from one page, filtered per viewer on every edge. */
export async function getMeetingWorkspace(actorId: string, meetingId: string) {
  z.string().uuid().parse(meetingId);
  return db.transaction(
    async (tx) => {
      const p = await principalFor(actorId, tx);
      const scope = await getReadableMeetingScope(p, meetingId, tx);
      if (!scope) throw new WorkspaceAccessError();
      const [record] = await tx
        .select()
        .from(workspaceMeeting)
        .where(eq(workspaceMeeting.id, meetingId));
      if (!record) throw new WorkspaceAccessError();
      const teamRole = record.teamId ? await getTeamRole(actorId, record.teamId, tx) : null;
      const isBoard = record.kind === "board";
      const opsRole = isBoard ? await getOperationsRole(actorId, tx) : null;
      const canManage = canManageMeeting(p, record, teamRole, opsRole);
      const canCreateTasks = isBoard && canCreateBoardTasks(p);
      const canPublishTasks = isBoard && canPublishBoardTasks(p);
      const [teamRecord] = record.teamId
        ? await tx.select({ name: team.name }).from(team).where(eq(team.id, record.teamId))
        : [];
      const [owner] = await tx
        .select({ name: member.displayName })
        .from(member)
        .where(eq(member.personId, record.createdBy));
      const [attendees, decisions, actionItems, contextTeams, contextProjects] = [
        await tx
          .select({
            memberId: workspaceMeetingAttendee.memberId,
            name: member.displayName,
            status: workspaceMeetingAttendee.status,
            archived: sql<boolean>`${member.archivedAt} is not null`,
          })
          .from(workspaceMeetingAttendee)
          .innerJoin(member, eq(member.personId, workspaceMeetingAttendee.memberId))
          .where(eq(workspaceMeetingAttendee.meetingId, meetingId))
          .orderBy(asc(member.displayName)),
        await listDecisions(actorId, meetingId, tx),
        await listMeetingTasks(actorId, meetingId, tx),
        isBoard
          ? await tx
              .select({ id: team.id, name: team.name })
              .from(workspaceMeetingTeam)
              .innerJoin(team, eq(team.id, workspaceMeetingTeam.teamId))
              .where(
                and(eq(workspaceMeetingTeam.meetingId, meetingId), readableTeamScope(p, team.id)),
              )
              .orderBy(asc(team.name))
          : [],
        isBoard
          ? await tx
              .select({ id: project.id, name: project.name })
              .from(workspaceMeetingProject)
              .innerJoin(project, eq(project.id, workspaceMeetingProject.projectId))
              .where(
                and(eq(workspaceMeetingProject.meetingId, meetingId), scopeReadableProjects(p)),
              )
              .orderBy(asc(project.name))
          : [],
      ];

      // Carryover review: board-only. Each task is shown only when independently readable.
      let reviewed: (Awaited<ReturnType<typeof listReadableTasks>>[number] & {
        statusAtReview: string;
        reviewedAt: Date;
        originTitle: string | null;
      })[] = [];
      let candidates: (Awaited<ReturnType<typeof listReadableTasks>>[number] & {
        category: TaskCategory;
        originTitle: string | null;
      })[] = [];
      if (isBoard) {
        const [active, reviews, visibleMeetings] = [
          await listReadableTasks(actorId, tx, carryoverScope(p, record)),
          await tx
            .select()
            .from(meetingTaskReview)
            .where(eq(meetingTaskReview.meetingId, meetingId)),
          await tx
            .select({ id: workspaceMeeting.id, title: workspaceMeeting.title })
            .from(workspaceMeeting)
            .where(scopeReadableMeetings(p)),
        ];
        const titles = new Map(visibleMeetings.map((row) => [row.id, row.title]));
        const historical = await listReviewedTasks(
          tx,
          actorId,
          reviews.map((row) => row.taskId),
        );
        const byId = new Map(historical.map((task) => [task.id, task]));
        const reviewedHere = new Set(reviews.map((row) => row.taskId));
        const today = new Date().toISOString().slice(0, 10);
        reviewed = reviews.flatMap((review) => {
          const task = byId.get(review.taskId);
          return task
            ? [
                {
                  ...task,
                  statusAtReview: review.statusAtReview,
                  reviewedAt: review.reviewedAt,
                  originTitle: task.meetingId ? (titles.get(task.meetingId) ?? null) : null,
                },
              ]
            : [];
        });
        candidates = active
          .filter((task) => !reviewedHere.has(task.id))
          .map((task) => ({
            ...task,
            category: carryoverCategory(task, today),
            originTitle: task.meetingId ? (titles.get(task.meetingId) ?? null) : null,
          }));
      }

      const manageChoices = canManage
        ? ([
            await tx
              .select({ id: member.personId, name: member.displayName })
              .from(member)
              .where(isNull(member.archivedAt))
              .orderBy(asc(member.displayName)),
            isBoard
              ? await tx
                  .select({ id: member.personId, name: member.displayName })
                  .from(member)
                  .where(boardReaderMembersScope())
                  .orderBy(asc(member.displayName))
              : [],
            await tx
              .select({ id: team.id, name: team.name })
              .from(team)
              .where(readableTeamScope(p, team.id))
              .orderBy(asc(team.name)),
            await listProjects(actorId, tx),
          ] as const)
        : null;
      const boardAssigneeIds = new Set(manageChoices?.[1].map((row) => row.id) ?? []);
      return {
        record,
        teamName: teamRecord?.name ?? null,
        ownerName: owner?.name ?? null,
        canManage,
        isBoard,
        attendees,
        decisions,
        canCreateTasks,
        canPublishTasks,
        archivedPublicationUnavailable:
          isBoard &&
          Boolean(record.archivedAt) &&
          canManageBoardMeetings(p, opsRole) &&
          actionItems.some((task) => task.boardVisibility === "restricted"),
        actionItems: actionItems.map((task) => ({
          ...task,
          assignmentNeedsReview: Boolean(
            canManage &&
              task.boardVisibility === "restricted" &&
              task.assigneeId &&
              !boardAssigneeIds.has(task.assigneeId),
          ),
        })),
        contextTeams,
        contextProjects,
        reviewed,
        candidates,
        choices: manageChoices
          ? {
              members: manageChoices[0],
              boardAssignees: canCreateTasks ? manageChoices[1] : [],
              teams: manageChoices[2],
              projects: manageChoices[3].map((row) => ({
                id: row.id,
                name: row.name,
                canEditTasks: row.canEditTasks,
                verticals: row.verticals,
              })),
            }
          : null,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** Prefill for a new board meeting: the running minutes document most recently linked. */
export async function getLatestMinutesUrl(actorId: string) {
  const p = await principalFor(actorId);
  if (!canManageBoardMeetings(p, await getOperationsRole(actorId))) return null;
  const [latest] = await db
    .select({ url: workspaceMeeting.minutesUrl })
    .from(workspaceMeeting)
    .where(
      and(
        eq(workspaceMeeting.kind, "board"),
        scopeReadableMeetings(p),
        sql`${workspaceMeeting.minutesUrl} is not null`,
      ),
    )
    .orderBy(desc(workspaceMeeting.heldAt))
    .limit(1);
  return latest?.url ?? null;
}

export async function canCreateBoardMeeting(actorId: string) {
  const p = await resolvePrincipal(actorId);
  return Boolean(p && canManageBoardMeetings(p, await getOperationsRole(actorId)));
}

/* ------------------------------------------------------------------ */
/* Meeting commands                                                    */
/* ------------------------------------------------------------------ */

export async function saveBoardMeeting(actorId: string, input: unknown, id?: string) {
  const data = boardMeetingInput.parse(input);
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    if (id) {
      const authorized = await authorizeMeetingMutation(tx, actorId, id);
      if (!authorized || authorized.meeting.kind !== "board") throw new WorkspaceAccessError();
      const old = authorized.meeting;
      if (old.heldAt.getTime() !== data.heldAt.getTime()) await assertReviewDateEditable(tx, id);
      await tx
        .update(workspaceMeeting)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(workspaceMeeting.id, id));
      const changes: Change = {};
      if (old.status !== data.status) changes.status = { previous: old.status, next: data.status };
      if (old.heldAt.getTime() !== data.heldAt.getTime())
        changes.heldAt = { previous: old.heldAt.toISOString(), next: data.heldAt.toISOString() };
      await recordWorkspaceActivity(
        tx,
        actorId,
        "meeting",
        id,
        "updated",
        changes,
        changedFields(old, data, ["title", "agenda", "notes", "minutesUrl", "minutesSectionUrl"]),
      );
      return id;
    }
    const principal = await resolvePrincipal(actorId, tx, true);
    if (!principal || !canManageBoardMeetings(principal, await getOperationsRole(actorId, tx)))
      throw new WorkspaceAccessError();
    const [row] = await tx
      .insert(workspaceMeeting)
      .values({ ...data, kind: "board", teamId: null, createdBy: actorId })
      .returning({ id: workspaceMeeting.id });
    if (!row) throw new WorkspaceAccessError();
    await recordWorkspaceActivity(tx, actorId, "meeting", row.id, "created", {
      kind: { previous: null, next: "board" },
      status: { previous: null, next: data.status },
    });
    return row.id;
  });
}

const NOTES_LIMIT = 12000;
/**
 * Adds one line to the meeting's notes. The row is locked first, so two people writing at the same
 * time both keep their line. The record names the field, never the text.
 */
export async function addMeetingNote(actorId: string, meetingId: string, input: string) {
  z.string().uuid().parse(meetingId);
  const line = z.string().trim().min(1, "Write a note first.").max(NOTES_LIMIT).parse(input);
  await db.transaction(async (tx) => {
    const authorized = await authorizeMeetingMutation(tx, actorId, meetingId);
    if (!authorized) throw new WorkspaceAccessError();
    const previous = authorized.meeting.notes;
    const notes = previous ? `${previous}\n${line}` : line;
    if (notes.length > NOTES_LIMIT)
      throw new MeetingRuleError("The notes are full. Shorten them in Edit meeting first.");
    await tx
      .update(workspaceMeeting)
      .set({ notes, updatedAt: new Date() })
      .where(eq(workspaceMeeting.id, meetingId));
    await recordWorkspaceActivity(tx, actorId, "meeting", meetingId, "updated", {}, ["notes"]);
  });
}

/** Marks a scheduled board meeting as held. Vertical meetings have no status to change. */
export async function finishMeeting(actorId: string, meetingId: string) {
  z.string().uuid().parse(meetingId);
  await db.transaction(async (tx) => {
    const authorized = await authorizeMeetingMutation(tx, actorId, meetingId);
    if (!authorized) throw new WorkspaceAccessError();
    const { kind, status } = authorized.meeting;
    if (kind !== "board" || status === "held") return;
    if (status !== "scheduled")
      throw new MeetingRuleError("This meeting was cancelled. Change its status in Edit meeting.");
    await tx
      .update(workspaceMeeting)
      .set({ status: "held", updatedAt: new Date() })
      .where(eq(workspaceMeeting.id, meetingId));
    await recordWorkspaceActivity(tx, actorId, "meeting", meetingId, "updated", {
      status: { previous: status, next: "held" },
    });
  });
}

/** Board meetings use board authority; vertical meetings keep the existing team-content path. */
export async function archiveMeeting(actorId: string, id: string) {
  z.string().uuid().parse(id);
  const [target] = await db
    .select({ kind: workspaceMeeting.kind })
    .from(workspaceMeeting)
    .where(eq(workspaceMeeting.id, id));
  if (!target) throw new WorkspaceAccessError();
  if (target.kind === "vertical") return archiveContent(actorId, "meeting", id);
  await db.transaction(async (tx) => {
    const authorized = await authorizeMeetingMutation(tx, actorId, id);
    if (!authorized || authorized.meeting.kind !== "board") throw new WorkspaceAccessError();
    await tx
      .update(workspaceMeeting)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(workspaceMeeting.id, id));
    await recordWorkspaceActivity(tx, actorId, "meeting", id, "archived", {
      archived: { previous: null, next: "true" },
    });
  });
}

/** Attendance is a typed fact about a meeting. It grants no read access to the meeting. */
export async function setMeetingAttendance(actorId: string, input: unknown) {
  const data = attendanceInput.parse(input);
  await db.transaction(async (tx) => {
    await lockTaskScope(tx, actorId, [], data.memberId);
    const authorized = await authorizeMeetingMutation(tx, actorId, data.meetingId);
    if (!authorized) throw new WorkspaceAccessError();
    const [existing] = await tx
      .select()
      .from(workspaceMeetingAttendee)
      .where(
        and(
          eq(workspaceMeetingAttendee.meetingId, data.meetingId),
          eq(workspaceMeetingAttendee.memberId, data.memberId),
        ),
      );
    if (data.status === "remove") {
      if (!existing) return;
      await tx
        .delete(workspaceMeetingAttendee)
        .where(
          and(
            eq(workspaceMeetingAttendee.meetingId, data.meetingId),
            eq(workspaceMeetingAttendee.memberId, data.memberId),
          ),
        );
      await recordWorkspaceActivity(tx, actorId, "meeting", data.meetingId, "attendance_removed", {
        memberId: { previous: data.memberId, next: null },
        status: { previous: existing.status, next: null },
      });
      return;
    }
    if (existing?.status === data.status) return;
    // Historical attendance may name a since-archived member; new records require an active member.
    const [target] = await tx
      .select({ id: member.personId, archivedAt: member.archivedAt })
      .from(member)
      .where(eq(member.personId, data.memberId))
      .for("share");
    if (!target || (target.archivedAt && !existing))
      throw new MeetingRuleError("Choose an active member.");
    await tx
      .insert(workspaceMeetingAttendee)
      .values({
        meetingId: data.meetingId,
        memberId: data.memberId,
        status: data.status,
        recordedBy: actorId,
      })
      .onConflictDoUpdate({
        target: [workspaceMeetingAttendee.meetingId, workspaceMeetingAttendee.memberId],
        set: { status: data.status, recordedBy: actorId, updatedAt: new Date() },
      });
    await recordWorkspaceActivity(tx, actorId, "meeting", data.meetingId, "attendance_recorded", {
      memberId: { previous: existing ? data.memberId : null, next: data.memberId },
      status: { previous: existing?.status ?? null, next: data.status },
    });
  });
}

/** Board meetings may discuss several verticals and projects. Association grants nothing. */
export async function setMeetingContext(actorId: string, input: unknown) {
  const data = meetingContextInput.parse(input);
  await db.transaction(async (tx) => {
    if (data.kind === "project") await lockTaskScope(tx, actorId, [data.targetId]);
    const authorized = await authorizeMeetingMutation(tx, actorId, data.meetingId);
    if (!authorized || authorized.meeting.kind !== "board") throw new WorkspaceAccessError();
    const table = data.kind === "team" ? workspaceMeetingTeam : workspaceMeetingProject;
    const targetColumn =
      data.kind === "team" ? workspaceMeetingTeam.teamId : workspaceMeetingProject.projectId;
    const match = and(eq(table.meetingId, data.meetingId), eq(targetColumn, data.targetId));
    if (data.kind === "team") {
      const [target] = await tx
        .select({ id: team.id })
        .from(team)
        .where(and(eq(team.id, data.targetId), readableTeamScope(authorized.principal, team.id)));
      if (!target) throw new WorkspaceAccessError();
    } else {
      // The actor must independently read the project; linking reveals nothing to anyone else.
      const [target] = await tx
        .select({ id: project.id })
        .from(project)
        .where(
          and(
            eq(project.id, data.targetId),
            data.operation === "add" ? isNull(project.archivedAt) : undefined,
            scopeReadableProjects(authorized.principal),
          ),
        );
      if (!target) throw new WorkspaceAccessError();
    }
    if (data.operation === "remove") {
      const removed = await tx.delete(table).where(match).returning();
      if (removed.length)
        await recordWorkspaceActivity(
          tx,
          actorId,
          "meeting",
          data.meetingId,
          `${data.kind === "team" ? "vertical" : "project"}_unlinked`,
          { [`${data.kind}Id`]: { previous: data.targetId, next: null } },
        );
      return;
    }
    const values = { meetingId: data.meetingId, createdBy: actorId };
    const inserted =
      data.kind === "team"
        ? await tx
            .insert(workspaceMeetingTeam)
            .values({ ...values, teamId: data.targetId })
            .onConflictDoNothing()
            .returning()
        : await tx
            .insert(workspaceMeetingProject)
            .values({ ...values, projectId: data.targetId })
            .onConflictDoNothing()
            .returning();
    if (inserted.length)
      await recordWorkspaceActivity(
        tx,
        actorId,
        "meeting",
        data.meetingId,
        `${data.kind === "team" ? "vertical" : "project"}_linked`,
        { [`${data.kind}Id`]: { previous: null, next: data.targetId } },
      );
  });
}

/* ------------------------------------------------------------------ */
/* Decisions                                                           */
/* ------------------------------------------------------------------ */

async function assertReadableProject(tx: PolicyTransaction, p: Principal, projectId: string) {
  const [target] = await tx
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.id, projectId), scopeReadableProjects(p)));
  if (!target) throw new WorkspaceAccessError();
}

/**
 * Records or corrects a decision. A change of direction is a new decision that
 * supersedes the earlier one; the earlier record is preserved unchanged.
 */
export async function saveDecision(actorId: string, input: unknown, id?: string) {
  const data = decisionInput.parse(input);
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    if (!(await authorizeMeetingMutation(tx, actorId, data.meetingId, false)))
      throw new WorkspaceAccessError();
    const newProject = id ? data.projectChange : data.projectId;
    const [previousContext] =
      id && data.projectChange
        ? await tx
            .select({ projectId: workspaceDecision.projectId })
            .from(workspaceDecision)
            .where(
              and(eq(workspaceDecision.id, id), eq(workspaceDecision.meetingId, data.meetingId)),
            )
        : [];
    const projects = [previousContext?.projectId, newProject === "clear" ? null : newProject];
    if (projects.some(Boolean)) {
      const principal = await principalFor(actorId, tx);
      for (const projectId of new Set(projects.filter((id): id is string => Boolean(id))))
        await assertReadableProject(tx, principal, projectId);
      await lockTaskScope(tx, actorId, projects);
    }
    const authorized = await authorizeMeetingMutation(tx, actorId, data.meetingId);
    if (!authorized) throw new WorkspaceAccessError();
    const { principal, meeting } = authorized;
    if (data.decidedOn && data.clearDecisionDate)
      throw new MeetingRuleError("Choose a new decision date or clear the date.");
    async function assertReadableTeam(teamId: string) {
      const [target] = await tx
        .select({ id: team.id })
        .from(team)
        .where(and(eq(team.id, teamId), readableTeamScope(principal, team.id)));
      if (!target) throw new WorkspaceAccessError();
    }
    const fields = {
      title: data.title,
      description: data.description,
      rationale: data.rationale,
      decidedOn: data.decidedOn ?? null,
      teamId: data.teamId,
      projectId: data.projectId,
    };
    if (id) {
      const [old] = await tx
        .select()
        .from(workspaceDecision)
        .where(
          and(
            eq(workspaceDecision.id, id),
            eq(workspaceDecision.meetingId, data.meetingId),
            isNull(workspaceDecision.archivedAt),
          ),
        )
        .for("update");
      if (!old) throw new WorkspaceAccessError();
      fields.decidedOn = data.clearDecisionDate ? null : (data.decidedOn ?? old.decidedOn);
      fields.teamId = old.teamId;
      fields.projectId = old.projectId;
      if (data.teamChange) {
        if (old.teamId) await assertReadableTeam(old.teamId);
        fields.teamId = data.teamChange === "clear" ? null : data.teamChange;
        if (fields.teamId) await assertReadableTeam(fields.teamId);
      }
      if (data.projectChange) {
        if (old.projectId !== previousContext?.projectId) throw new WorkspaceAccessError();
        if (old.projectId) await assertReadableProject(tx, principal, old.projectId);
        fields.projectId = data.projectChange === "clear" ? null : data.projectChange;
        if (fields.projectId) await assertReadableProject(tx, principal, fields.projectId);
      }
      await tx
        .update(workspaceDecision)
        .set({ ...fields, updatedAt: new Date() })
        .where(eq(workspaceDecision.id, id));
      const changes: Change = {};
      for (const key of ["teamId", "projectId", "decidedOn"] as const)
        if ((old[key] ?? null) !== (fields[key] ?? null))
          changes[key] = { previous: old[key] ?? null, next: fields[key] ?? null };
      await recordWorkspaceActivity(
        tx,
        actorId,
        "decision",
        id,
        "updated",
        changes,
        changedFields(old, fields, ["title", "description", "rationale"]),
      );
      return id;
    }
    if (!/[\p{L}\p{N}]/u.test(data.rationale))
      throw new MeetingRuleError("Explain the rationale for this decision.");
    if (data.teamId) await assertReadableTeam(data.teamId);
    if (data.projectId) await assertReadableProject(tx, principal, data.projectId);
    if (data.supersedesDecisionId) {
      const [previous] = await tx
        .select({
          id: workspaceDecision.id,
          kind: workspaceMeeting.kind,
          teamId: workspaceMeeting.teamId,
        })
        .from(workspaceDecision)
        .innerJoin(workspaceMeeting, eq(workspaceMeeting.id, workspaceDecision.meetingId))
        .where(
          and(
            eq(workspaceDecision.id, data.supersedesDecisionId),
            isNull(workspaceDecision.archivedAt),
          ),
        )
        .for("update", { of: workspaceDecision });
      if (!previous || previous.kind !== meeting.kind || previous.teamId !== meeting.teamId)
        throw new WorkspaceAccessError();
      const [already] = await tx
        .select({ id: workspaceDecision.id })
        .from(workspaceDecision)
        .where(eq(workspaceDecision.supersedesDecisionId, data.supersedesDecisionId));
      if (already) throw new MeetingRuleError("This decision has already been superseded.");
    }
    const [row] = await tx
      .insert(workspaceDecision)
      .values({
        ...fields,
        meetingId: data.meetingId,
        supersedesDecisionId: data.supersedesDecisionId,
        createdBy: actorId,
      })
      .returning({ id: workspaceDecision.id });
    if (!row) throw new WorkspaceAccessError();
    await recordWorkspaceActivity(tx, actorId, "decision", row.id, "created", {
      meetingId: { previous: null, next: data.meetingId },
      ...(fields.teamId ? { teamId: { previous: null, next: fields.teamId } } : {}),
      ...(fields.projectId ? { projectId: { previous: null, next: fields.projectId } } : {}),
      ...(data.supersedesDecisionId
        ? { supersedesDecisionId: { previous: null, next: data.supersedesDecisionId } }
        : {}),
    });
    if (data.supersedesDecisionId)
      await recordWorkspaceActivity(
        tx,
        actorId,
        "decision",
        data.supersedesDecisionId,
        "superseded",
        { supersededById: { previous: null, next: row.id } },
      );
    return row.id;
  });
}

export async function archiveDecision(actorId: string, id: string) {
  z.string().uuid().parse(id);
  const [row] = await db
    .select({ meetingId: workspaceDecision.meetingId })
    .from(workspaceDecision)
    .where(eq(workspaceDecision.id, id));
  if (!row) throw new WorkspaceAccessError();
  await db.transaction(async (tx) => {
    const authorized = await authorizeMeetingMutation(tx, actorId, row.meetingId);
    if (!authorized) throw new WorkspaceAccessError();
    const [archived] = await tx
      .update(workspaceDecision)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(workspaceDecision.id, id), isNull(workspaceDecision.archivedAt)))
      .returning({ id: workspaceDecision.id });
    if (!archived) throw new WorkspaceAccessError();
    await recordWorkspaceActivity(tx, actorId, "decision", id, "archived", {
      archived: { previous: null, next: "true" },
    });
  });
}

/* ------------------------------------------------------------------ */
/* Action items: review and publication                                */
/* ------------------------------------------------------------------ */

/**
 * Records that a later board meeting reviewed an existing canonical task. The task
 * is not cloned and its status is not changed; the status at review is kept as history.
 */
export async function setTaskReview(actorId: string, input: unknown) {
  const data = taskReviewInput.parse(input);
  await db.transaction(async (tx) => {
    const preliminary = await authorizeMeetingMutation(tx, actorId, data.meetingId, false);
    if (!preliminary || preliminary.meeting.kind !== "board") throw new WorkspaceAccessError();
    const historical = data.operation === "remove";
    const target = await findReadableTask(tx, preliminary.principal, data.taskId, { historical });
    if (!target) throw new WorkspaceAccessError();
    await lockTaskScope(tx, actorId, [target.projectId]);
    const principal = await resolvePrincipal(actorId, tx);
    if (!principal) throw new WorkspaceAccessError();
    const task = await findReadableTask(tx, principal, data.taskId, { historical, lock: true });
    if (!task || task.projectId !== target.projectId || task.teamId !== target.teamId)
      throw new WorkspaceAccessError();
    const meetings = [
      ...new Set([data.meetingId, ...(task.meetingId ? [task.meetingId] : [])]),
    ].sort();
    for (const id of meetings) {
      await tx
        .select({ id: workspaceMeeting.id })
        .from(workspaceMeeting)
        .where(eq(workspaceMeeting.id, id))
        .for("update");
    }
    const authorized = await authorizeMeetingMutation(tx, actorId, data.meetingId);
    if (!authorized || authorized.meeting.kind !== "board") throw new WorkspaceAccessError();
    if (data.operation === "remove") {
      const removed = await tx
        .delete(meetingTaskReview)
        .where(
          and(
            eq(meetingTaskReview.meetingId, data.meetingId),
            eq(meetingTaskReview.taskId, data.taskId),
          ),
        )
        .returning();
      if (removed.length)
        await recordWorkspaceActivity(
          tx,
          actorId,
          "meeting",
          data.meetingId,
          "task_review_removed",
          {
            taskId: { previous: data.taskId, next: null },
          },
        );
      return;
    }
    if (task.meetingId === data.meetingId)
      throw new MeetingRuleError("This action item originated in this meeting.");
    const [eligible] = await tx
      .select({ id: projectTask.id })
      .from(projectTask)
      .where(and(eq(projectTask.id, task.id), carryoverScope(principal, authorized.meeting)));
    if (!eligible) throw new MeetingRuleError("This task is unavailable for carryover review.");
    const inserted = await tx
      .insert(meetingTaskReview)
      .values({
        meetingId: data.meetingId,
        taskId: data.taskId,
        statusAtReview: task.status,
        reviewedBy: actorId,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted.length)
      await recordWorkspaceActivity(tx, actorId, "meeting", data.meetingId, "task_review_added", {
        taskId: { previous: null, next: data.taskId },
        statusAtReview: { previous: null, next: task.status },
      });
  });
}

/**
 * Explicitly publishes a restricted board action item to its ordinary task audience.
 * Only the task fields (title, description, vertical, project, assignee, status,
 * priority, due date) become visible; the source meeting stays restricted. The
 * publisher can revise the title and description before publication. Publication is
 * one-way and preserves the canonical task ID.
 */
export async function publishBoardTask(actorId: string, input: unknown) {
  const data = publishTaskInput.parse(input);
  await db.transaction(async (tx) => {
    const preliminary = await resolvePrincipal(actorId, tx);
    if (!preliminary || !canPublishBoardTasks(preliminary)) throw new WorkspaceAccessError();
    // Project-first lock order and live task-write authority, shared with every task command.
    const task = await lockedTask(tx, actorId, data.taskId);
    const principal = await resolvePrincipal(actorId, tx);
    if (!principal || !canPublishBoardTasks(principal)) throw new WorkspaceAccessError();
    if (task.boardVisibility !== "restricted" || !task.meetingId)
      throw new MeetingRuleError("Only restricted board action items can be published.");
    if (
      task.updatedAt.toISOString() !== data.expectedUpdatedAt ||
      task.projectId !== data.projectId ||
      task.teamId !== data.teamId ||
      task.assigneeId !== data.assigneeId
    )
      throw new MeetingRuleError(
        "The task or its audience changed. Open a new publication preview.",
      );
    const [meeting] = await tx
      .select({ id: workspaceMeeting.id })
      .from(workspaceMeeting)
      .where(
        and(
          eq(workspaceMeeting.id, task.meetingId),
          eq(workspaceMeeting.kind, "board"),
          isNull(workspaceMeeting.archivedAt),
        ),
      )
      .for("share");
    if (!meeting) throw new WorkspaceAccessError();
    await tx
      .update(projectTask)
      .set({
        title: data.title,
        description: data.description,
        boardVisibility: "published",
        publishedAt: new Date(),
        publishedBy: actorId,
        updatedAt: sql`greatest(clock_timestamp(), ${projectTask.updatedAt} + interval '1 millisecond')`,
      })
      .where(eq(projectTask.id, data.taskId));
    await recordWorkspaceActivity(
      tx,
      actorId,
      "meeting",
      task.meetingId,
      "task_published",
      {
        taskId: { previous: data.taskId, next: data.taskId },
        boardVisibility: { previous: "restricted", next: "published" },
      },
      changedFields(task, data, ["title", "description"]),
    );
  });
}
