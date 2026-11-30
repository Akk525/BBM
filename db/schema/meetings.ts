import { index, pgEnum, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { member } from "./identity";
import { project, team } from "./organization";
import { projectTask, taskStatus, workspaceMeeting } from "./workspace";

/**
 * Typed meeting relationships. None of these rows grants access to either end:
 * attendance, discussion context, and task review are facts about a meeting,
 * resolved independently of meeting, project, vertical, and task authorization.
 */
export const attendanceStatus = pgEnum("attendance_status", [
  "present",
  "remote",
  "excused",
  "absent",
]);

export const workspaceMeetingAttendee = pgTable(
  "workspace_meeting_attendee",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => workspaceMeeting.id),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    status: attendanceStatus("status").notNull().default("present"),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => member.personId),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.meetingId, table.memberId] }),
    index("workspace_meeting_attendee_member_idx").on(table.memberId),
  ],
);

export const workspaceMeetingTeam = pgTable(
  "workspace_meeting_team",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => workspaceMeeting.id),
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.meetingId, table.teamId] }),
    index("workspace_meeting_team_team_idx").on(table.teamId, table.meetingId),
  ],
);

export const workspaceMeetingProject = pgTable(
  "workspace_meeting_project",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => workspaceMeeting.id),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.meetingId, table.projectId] }),
    index("workspace_meeting_project_project_idx").on(table.projectId, table.meetingId),
  ],
);

/**
 * A later meeting reviewing an existing canonical task. Origin stays on
 * project_task.meeting_id; reviews never clone tasks or change their status.
 */
export const meetingTaskReview = pgTable(
  "meeting_task_review",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => workspaceMeeting.id),
    taskId: uuid("task_id")
      .notNull()
      .references(() => projectTask.id),
    statusAtReview: taskStatus("status_at_review").notNull(),
    reviewedBy: uuid("reviewed_by")
      .notNull()
      .references(() => member.personId),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.meetingId, table.taskId] }),
    index("meeting_task_review_task_idx").on(table.taskId, table.meetingId),
  ],
);
