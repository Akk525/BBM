import { index, pgEnum, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { opportunity, organization } from "./crm";
import { member } from "./identity";
import { project } from "./organization";

export const projectOrganizationType = pgEnum("project_organization_type", [
  "partner",
  "sponsor",
  "host",
]);
export const projectOrganization = pgTable(
  "project_organization",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id),
    relationshipType: projectOrganizationType("relationship_type").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.organizationId, table.relationshipType] }),
    index("project_organization_reverse_idx").on(table.organizationId, table.projectId),
  ],
);
export const projectOpportunity = pgTable(
  "project_opportunity",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunity.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.opportunityId] }),
    index("project_opportunity_reverse_idx").on(table.opportunityId, table.projectId),
  ],
);
