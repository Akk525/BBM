import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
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
/** Vertical meetings keep team scope; board meetings are organization-level records. */
export const meetingKind = pgEnum("meeting_kind", ["vertical", "board"]);
export const meetingStatus = pgEnum("meeting_status", ["scheduled", "held", "cancelled"]);
/** NULL means an ordinary task; board-derived tasks are restricted until explicitly published. */
export const boardTaskVisibility = pgEnum("board_task_visibility", ["restricted", "published"]);

export const workspaceMeeting = pgTable(
  "workspace_meeting",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: meetingKind("kind").notNull().default("vertical"),
    teamId: uuid("team_id").references(() => team.id),
    title: text("title").notNull(),
    heldAt: timestamp("held_at", { withTimezone: true }).notNull(),
    agenda: text("agenda").notNull().default(""),
    notes: text("notes").notNull().default(""),
    status: meetingStatus("status"),
    minutesUrl: text("minutes_url"),
    minutesSectionUrl: text("minutes_section_url"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("workspace_meeting_team_date_idx").on(table.teamId, table.heldAt),
    index("workspace_meeting_kind_date_idx").on(table.kind, table.heldAt),
    check(
      "workspace_meeting_kind_scope",
      sql`(${table.kind} = 'vertical' and ${table.teamId} is not null and ${table.status} is null) or (${table.kind} = 'board' and ${table.teamId} is null and ${table.status} is not null)`,
    ),
    check(
      "workspace_meeting_minutes_http_url",
      sql`${table.minutesUrl} is null or ${table.minutesUrl} ~ '^https?://'`,
    ),
    check(
      "workspace_meeting_section_http_url",
      sql`${table.minutesSectionUrl} is null or ${table.minutesSectionUrl} ~ '^https?://'`,
    ),
  ],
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
    boardVisibility: boardTaskVisibility("board_visibility"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishedBy: uuid("published_by").references(() => member.personId),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "task_board_visibility_origin",
      sql`${table.boardVisibility} is null or ${table.meetingId} is not null`,
    ),
    check(
      "task_board_publication_consistent",
      sql`(${table.boardVisibility} is not distinct from 'published' and ${table.publishedAt} is not null and ${table.publishedBy} is not null) or (${table.boardVisibility} is distinct from 'published' and ${table.publishedAt} is null and ${table.publishedBy} is null)`,
    ),
    index("project_task_meeting_idx").on(table.meetingId),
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
    description: text("description").notNull().default(""),
    rationale: text("rationale").notNull().default(""),
    decidedOn: date("decided_on"),
    teamId: uuid("team_id").references(() => team.id),
    projectId: uuid("project_id").references(() => project.id),
    supersedesDecisionId: uuid("supersedes_decision_id").references(
      (): AnyPgColumn => workspaceDecision.id,
    ),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("workspace_decision_meeting_idx").on(table.meetingId),
    unique("workspace_decision_supersedes_unique").on(table.supersedesDecisionId),
    check(
      "workspace_decision_not_self_superseding",
      sql`${table.supersedesDecisionId} is null or ${table.supersedesDecisionId} <> ${table.id}`,
    ),
  ],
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
