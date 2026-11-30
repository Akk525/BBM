import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { member } from "./identity";
import { project, projectTeam, team } from "./organization";

export const taskStatus = pgEnum("task_status", [
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
]);
export const taskPriority = pgEnum("task_priority", ["low", "medium", "high"]);

export const workspaceMeeting = pgTable(
  "workspace_meeting",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id),
    title: text("title").notNull(),
    heldAt: timestamp("held_at", { withTimezone: true }).notNull(),
    notes: text("notes").notNull().default(""),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("workspace_meeting_team_date_idx").on(table.teamId, table.heldAt)],
);

export const projectTask = pgTable(
  "project_task",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id),
    projectId: uuid("project_id").references(() => project.id),
    meetingId: uuid("meeting_id").references(() => workspaceMeeting.id),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    assigneeId: uuid("assignee_id").references(() => member.personId),
    status: taskStatus("status").notNull().default("todo"),
    priority: taskPriority("priority").notNull().default("medium"),
    dueDate: date("due_date"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "task_project_participation_fk",
      columns: [table.projectId, table.teamId],
      foreignColumns: [projectTeam.projectId, projectTeam.teamId],
    }),
    index("task_team_status_idx").on(table.teamId, table.status),
    check("task_title_nonempty", sql`length(trim(${table.title})) > 0`),
    index("project_task_project_idx").on(table.projectId),
    unique("project_task_project_id_key").on(table.projectId, table.id),
    index("project_task_assignee_due_idx").on(table.assigneeId, table.dueDate),
  ],
);

export const workspaceEvent = pgTable(
  "workspace_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    location: text("location").notNull().default(""),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("workspace_event_team_start_idx").on(table.teamId, table.startsAt),
    check("workspace_event_date_order", sql`${table.endsAt} >= ${table.startsAt}`),
  ],
);

export const workspaceDecision = pgTable(
  "workspace_decision",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => workspaceMeeting.id),
    title: text("title").notNull(),
    rationale: text("rationale").notNull().default(""),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("workspace_decision_meeting_idx").on(table.meetingId)],
);

export const workspaceDocument = pgTable(
  "workspace_document",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    url: text("url").notNull(),
    kind: text("kind").notNull().default("other"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("workspace_document_team_idx").on(table.teamId),
    check("workspace_document_http_url", sql`${table.url} ~ '^https?://'`),
  ],
);
