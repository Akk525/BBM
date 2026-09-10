import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { member, walletIdentity } from "./identity";

export const accessRequestStatus = pgEnum("access_request_status", [
  "pending",
  "approved",
  "denied",
]);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    walletIdentityId: uuid("wallet_identity_id")
      .notNull()
      .references(() => walletIdentity.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
  },
  (table) => [
    check("session_id_256_bit_hex_check", sql`${table.id} ~ '^[0-9a-f]{64}$'`),
    index("session_expires_at_idx").on(table.expiresAt),
  ],
);

export const authNonce = pgTable(
  "auth_nonce",
  {
    nonce: text("nonce").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    issuedToIp: text("issued_to_ip").notNull(),
  },
  (table) => [
    index("auth_nonce_expires_at_idx").on(table.expiresAt),
    index("auth_nonce_unconsumed_idx").on(table.nonce).where(sql`${table.consumedAt} IS NULL`),
  ],
);

export const accessRequest = pgTable(
  "access_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    address: text("address").notNull().unique(),
    displayName: text("display_name").notNull(),
    contact: text("contact").notNull(),
    message: text("message").notNull(),
    status: accessRequestStatus("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedBy: uuid("decided_by").references(() => member.personId),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [
    check("access_request_address_lowercase_hex_check", sql`${table.address} ~ '^0x[0-9a-f]{40}$'`),
  ],
);

export const rateLimitWindow = pgTable(
  "rate_limit_window",
  {
    route: text("route").notNull(),
    subject: text("subject").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(1),
  },
  (table) => [
    primaryKey({ columns: [table.route, table.subject] }),
    index("rate_limit_window_expires_at_idx").on(table.expiresAt),
    index("rate_limit_window_window_start_idx").on(table.windowStart),
    check("rate_limit_window_count_positive_check", sql`${table.count} > 0`),
  ],
);
