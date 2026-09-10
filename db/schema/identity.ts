import { sql } from "drizzle-orm";
import { check, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const personKind = pgEnum("person_kind", ["member", "external_contact"]);

export const orgPermission = pgEnum("org_permission", ["administrator", "leadership", "member"]);

export const person = pgTable("person", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: personKind("kind").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const member = pgTable("member", {
  personId: uuid("person_id")
    .primaryKey()
    .references(() => person.id),
  displayName: text("display_name").notNull(),
  orgPermission: orgPermission("org_permission").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

export const walletIdentity = pgTable(
  "wallet_identity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    address: text("address").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "wallet_identity_address_lowercase_hex_check",
      sql`${table.address} ~ '^0x[0-9a-f]{40}$'`,
    ),
  ],
);
