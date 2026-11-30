import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { member } from "./identity";
import { project } from "./organization";
import { projectTask } from "./workspace";

export const milestoneStatus = pgEnum("milestone_status", [
  "planned",
  "in_progress",
  "blocked",
  "completed",
  "cancelled",
]);

export const outcomeCategory = pgEnum("outcome_category", [
  "prototype_completed",
  "deployment",
  "research_deliverable",
  "educational_deliverable",
  "hackathon_submission",
  "partner_adoption",
  "discontinued_initiative",
  "other",
]);

export const projectMilestone = pgTable(
  "project_milestone",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    title: text("title").notNull(),
    description: text("description"),
    status: milestoneStatus("status").notNull().default("planned"),
    targetDate: date("target_date"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    position: integer("position").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    unique("project_milestone_project_id_key").on(table.projectId, table.id),
    index("project_milestone_order_idx").on(table.projectId, table.position, table.id),
    check("project_milestone_title_nonempty", sql`length(trim(${table.title})) > 0`),
    check("project_milestone_position_nonnegative", sql`${table.position} >= 0`),
    check(
      "project_milestone_completion",
      sql`
      (${table.status} = 'completed') = (${table.completedAt} is not null)
      and (${table.completedAt} is null or ${table.completedAt} between ${table.createdAt} and ${table.updatedAt})
    `,
    ),
    check(
      "project_milestone_dates",
      sql`
      ${table.updatedAt} >= ${table.createdAt}
      and (${table.archivedAt} is null or ${table.archivedAt} between ${table.createdAt} and ${table.updatedAt})
    `,
    ),
  ],
);

export const projectMilestoneTask = pgTable(
  "project_milestone_task",
  {
    projectId: uuid("project_id").notNull(),
    milestoneId: uuid("milestone_id").notNull(),
    taskId: uuid("task_id").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.milestoneId, table.taskId] }),
    foreignKey({
      name: "project_milestone_task_milestone_fk",
      columns: [table.projectId, table.milestoneId],
      foreignColumns: [projectMilestone.projectId, projectMilestone.id],
    }),
    foreignKey({
      name: "project_milestone_task_task_fk",
      columns: [table.projectId, table.taskId],
      foreignColumns: [projectTask.projectId, projectTask.id],
    }),
    index("project_milestone_task_task_idx").on(table.projectId, table.taskId),
  ],
);

export const projectUpdate = pgTable(
  "project_update",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    authorId: uuid("author_id")
      .notNull()
      .references(() => member.personId),
    reportedAt: timestamp("reported_at", { withTimezone: true }).notNull().defaultNow(),
    summary: text("summary").notNull(),
    blockers: text("blockers"),
    nextSteps: text("next_steps"),
    periodStart: date("period_start"),
    periodEnd: date("period_end"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("project_update_chronology_idx").on(
      table.projectId,
      table.reportedAt.desc(),
      table.id.desc(),
    ),
    check("project_update_summary_nonempty", sql`length(trim(${table.summary})) > 0`),
    check(
      "project_update_period",
      sql`
      (${table.periodStart} is null and ${table.periodEnd} is null)
      or (${table.periodStart} is not null and ${table.periodEnd} is not null and ${table.periodStart} <= ${table.periodEnd})
    `,
    ),
    check("project_update_dates", sql`${table.updatedAt} >= ${table.createdAt}`),
  ],
);

export const projectOutcome = pgTable(
  "project_outcome",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    category: outcomeCategory("category").notNull(),
    description: text("description").notNull(),
    outcomeDate: date("outcome_date").notNull(),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => member.personId),
    evidenceUrl: text("evidence_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("project_outcome_chronology_idx").on(
      table.projectId,
      table.outcomeDate.desc(),
      table.id.desc(),
    ),
    check("project_outcome_description_nonempty", sql`length(trim(${table.description})) > 0`),
    check("project_outcome_evidence_http", sql`${table.evidenceUrl} ~ '^https?://[^[:space:]]+$'`),
    check("project_outcome_dates", sql`${table.updatedAt} >= ${table.createdAt}`),
  ],
);
