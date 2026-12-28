import {
  type AnyPgColumn,
  date,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { member, person } from "./identity";

export const opportunityKind = pgEnum("opportunity_kind", [
  "sponsorship",
  "collaboration",
  "workshop",
  "grant",
  "technical_partnership",
  "event",
]);
export const opportunityStage = pgEnum("opportunity_stage", [
  "prospect",
  "contacted",
  "meeting",
  "pitching",
  "negotiating",
  "active",
  "dormant",
  "closed",
]);

export const organization = pgTable("organization", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  website: text("website"),
  relationshipOwnerId: uuid("relationship_owner_id").references(() => member.personId),
  /** Optional. The service keeps it to an active contact of this organization. */
  mainContactId: uuid("main_contact_id").references((): AnyPgColumn => externalContact.personId, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

export const externalContact = pgTable(
  "external_contact",
  {
    personId: uuid("person_id")
      .primaryKey()
      .references(() => person.id),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id),
    displayName: text("display_name").notNull(),
    email: text("email"),
    title: text("title"),
    notes: text("notes").notNull().default(""),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("external_contact_organization_id_idx").on(table.organizationId)],
);

export const opportunity = pgTable(
  "opportunity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    notes: text("notes").notNull().default(""),
    kind: opportunityKind("kind").notNull(),
    stage: opportunityStage("stage").notNull().default("prospect"),
    ownerId: uuid("owner_id").references(() => member.personId),
    nextFollowUp: date("next_follow_up"),
    /** What happens next, in the owner's words. Shown to CRM readers only. */
    nextStep: text("next_step").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("opportunity_organization_id_idx").on(table.organizationId),
    index("opportunity_next_follow_up_idx").on(table.nextFollowUp),
  ],
);

export const activity = pgTable(
  "activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => member.personId),
    actorAddress: text("actor_address"),
    organizationId: uuid("organization_id").references(() => organization.id),
    subjectType: text("subject_type").notNull(),
    subjectId: uuid("subject_id").notNull(),
    verb: text("verb").notNull(),
    payload: jsonb("payload")
      .$type<{
        fields?: string[];
        summary?: string;
        changes?: Record<string, { previous: string | null; next: string | null }>;
      }>()
      .notNull()
      .default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("activity_organization_occurred_idx").on(table.organizationId, table.occurredAt),
    index("activity_subject_idx").on(table.subjectType, table.subjectId),
  ],
);
