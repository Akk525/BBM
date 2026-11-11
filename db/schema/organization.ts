import {
  date,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { member } from "./identity";

export const teamRole = pgEnum("team_role", ["lead", "member"]);
export const projectType = pgEnum("project_type", [
  "development",
  "research",
  "education",
  "operations",
]);
export const projectStatus = pgEnum("project_status", ["active", "paused", "completed"]);
export const projectRole = pgEnum("project_role", ["lead", "contributor", "viewer"]);

export const team = pgTable("team", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  slug: text("slug").notNull().unique(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const teamMembership = pgTable(
  "team_membership",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    role: teamRole("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.memberId] }),
    index("team_membership_member_id_idx").on(table.memberId),
  ],
);

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id").references(() => team.id),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    type: projectType("type").notNull(),
    status: projectStatus("status").notNull().default("active"),
    dueDate: date("due_date"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("project_team_id_idx").on(table.teamId)],
);

export const projectMembership = pgTable(
  "project_membership",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    role: projectRole("role").notNull().default("viewer"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.memberId] }),
    index("project_membership_member_id_idx").on(table.memberId),
  ],
);
