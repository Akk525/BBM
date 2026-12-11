import { type SQL, sql } from "drizzle-orm";
import {
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { formatInstant, parseInstant } from "../../lib/progression/instant";
import { member } from "./identity";
import { project, projectRole, team, teamRole } from "./organization";

/**
 * Slice 05 history. Live `team_membership` / `project_membership` stay authoritative for access;
 * these tables are descriptive and never grant anything. See
 * docs/superpowers/specs/2026-12-06-slice05-member-progression-design.md.
 */
export const boundaryPrecision = pgEnum("boundary_precision", [
  "instant",
  "day",
  "semester",
  "unknown",
]);
export const academicSeason = pgEnum("academic_season", ["spring", "summer", "fall"]);
export const periodEndState = pgEnum("period_end_state", ["ongoing", "ended"]);
export const historySource = pgEnum("history_source", ["live", "migration", "manual"]);
export const lifecycleStage = pgEnum("lifecycle_stage", ["new", "active", "inactive", "alumni"]);

/** Range values are read as text; the domain layer recomputes bounds from typed columns. */
const tstzrange = customType<{ data: string; driverData: string }>({
  dataType: () => "tstzrange",
});

/**
 * Boundary instants keep PostgreSQL's microseconds (lib/progression/instant.ts): read as exact
 * text into an `Instant`, written as six-digit UTC text. Plain `timestamp` columns would truncate
 * to a millisecond `Date`.
 */
const instant = customType<{ data: Date; driverData: string }>({
  dataType: () => "timestamp with time zone",
  fromDriver: (value) => parseInstant(value),
  toDriver: (value) => formatInstant(value),
});

function startColumns() {
  return {
    startPrecision: boundaryPrecision("start_precision").notNull(),
    startAt: instant("start_at"),
    startDate: date("start_date"),
    startYear: smallint("start_year"),
    startSeason: academicSeason("start_season"),
  };
}
function endColumns() {
  return {
    endState: periodEndState("end_state").notNull(),
    endPrecision: boundaryPrecision("end_precision"),
    endAt: instant("end_at"),
    endDate: date("end_date"),
    endYear: smallint("end_year"),
    endSeason: academicSeason("end_season"),
  };
}
/**
 * Provenance of a membership or role END when it differs from the row's `source`. NULL: the end
 * (if any) came from the same source as the row. 'live': a live membership change closed a
 * migration-derived period. The row's original `source` is never rewritten.
 */
function endSourceColumn() {
  return { endSource: historySource("end_source") };
}

function provenanceColumns() {
  return {
    source: historySource("source").notNull(),
    recordedBy: uuid("recorded_by").references(() => member.personId),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    correctedBy: uuid("corrected_by").references(() => member.personId),
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
  };
}

const certainCore = sql.raw(
  `"public"."progression_certain_core"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)`,
);
function spanColumn() {
  return { certainSpan: tstzrange("certain_span").generatedAlwaysAs(certainCore) };
}

/** Exactly the columns for the boundary's precision are set. */
export function boundaryShape(prefix: string, precision: string): string {
  const [a, d, y, s] = ["at", "date", "year", "season"].map((c) => `${prefix}_${c}`);
  return `((${precision} = 'instant' AND ${a} IS NOT NULL AND ${d} IS NULL AND ${y} IS NULL AND ${s} IS NULL)
 OR (${precision} = 'day' AND ${a} IS NULL AND ${d} IS NOT NULL AND ${y} IS NULL AND ${s} IS NULL)
 OR (${precision} = 'semester' AND ${a} IS NULL AND ${d} IS NULL AND ${y} BETWEEN 1990 AND 2100 AND ${s} IS NOT NULL)
 OR (${precision} = 'unknown' AND ${a} IS NULL AND ${d} IS NULL AND ${y} IS NULL AND ${s} IS NULL))`;
}

/** Instants are finite and inside the years the exact text contract renders (instant.ts). */
const instantRange = (column: string) =>
  `(${column} IS NULL OR (${column} >= '1900-01-01 00:00:00+00' AND ${column} < '9000-01-01 00:00:00+00'))`;

/** Exact instants come only from live capture: the row's own source, or its live end source. */
const capturedInstants =
  "((start_precision <> 'instant' OR source = 'live') AND (end_precision IS DISTINCT FROM 'instant' OR COALESCE(end_source, source) = 'live'))";

function intervalChecks(): SQL[] {
  return [
    sql.raw(boundaryShape("start", "start_precision")),
    sql.raw(`((end_state = 'ongoing' AND end_precision IS NULL AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_state = 'ended' AND end_precision IS NOT NULL AND ${boundaryShape("end", "end_precision")}))`),
    sql.raw(
      `"public"."progression_consistent"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)`,
    ),
    sql.raw("(source <> 'manual' OR recorded_by IS NOT NULL)"),
    sql.raw(
      "(source = 'live' OR (start_precision <> 'instant' AND end_precision IS DISTINCT FROM 'instant'))",
    ),
  ];
}

function checksFor(table: string, extra: SQL[] = [], options: { endSource?: boolean } = {}) {
  const [shape, end, consistent, recorder, instants] = intervalChecks();
  return [
    check(`${table}_start_shape_check`, shape as SQL),
    check(`${table}_end_shape_check`, end as SQL),
    check(`${table}_consistent_check`, consistent as SQL),
    check(`${table}_recorder_check`, recorder as SQL),
    check(
      `${table}_instant_source_check`,
      options.endSource ? sql.raw(capturedInstants) : (instants as SQL),
    ),
    check(
      `${table}_instant_range_check`,
      sql.raw(`(${instantRange("start_at")} AND ${instantRange("end_at")})`),
    ),
    ...(options.endSource
      ? [
          check(
            `${table}_end_source_check`,
            sql.raw(
              "(end_source IS NULL OR (end_source = 'live' AND source = 'migration' AND end_state = 'ended' AND end_precision = 'instant'))",
            ),
          ),
        ]
      : []),
    ...extra.map((condition, index) => check(`${table}_rule_${index + 1}_check`, condition)),
  ];
}

const manualEnded = sql.raw("(source <> 'manual' OR end_state = 'ended')");
/** Membership and role periods: live capture may close a migration-derived period. */
const membershipChecks = (table: string) => checksFor(table, [manualEnded], { endSource: true });

export const teamMembershipPeriod = pgTable(
  "team_membership_period",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id),
    ...startColumns(),
    ...endColumns(),
    ...endSourceColumn(),
    ...spanColumn(),
    ...provenanceColumns(),
  },
  (table) => [
    unique("team_membership_period_scope_key").on(table.id, table.memberId, table.teamId),
    uniqueIndex("team_membership_period_ongoing_idx")
      .on(table.memberId, table.teamId)
      .where(sql`${table.endState} = 'ongoing'`),
    index("team_membership_period_team_idx").on(table.teamId, table.memberId),
    ...membershipChecks("team_membership_period"),
  ],
);

export const teamRolePeriod = pgTable(
  "team_role_period",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipPeriodId: uuid("membership_period_id").notNull(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id),
    role: teamRole("role").notNull(),
    ...startColumns(),
    ...endColumns(),
    ...endSourceColumn(),
    ...spanColumn(),
    ...provenanceColumns(),
  },
  (table) => [
    foreignKey({
      name: "team_role_period_parent_fk",
      columns: [table.membershipPeriodId, table.memberId, table.teamId],
      foreignColumns: [
        teamMembershipPeriod.id,
        teamMembershipPeriod.memberId,
        teamMembershipPeriod.teamId,
      ],
    }),
    uniqueIndex("team_role_period_ongoing_idx")
      .on(table.membershipPeriodId)
      .where(sql`${table.endState} = 'ongoing'`),
    index("team_role_period_member_idx").on(table.memberId, table.teamId),
    ...membershipChecks("team_role_period"),
  ],
);

export const projectMembershipPeriod = pgTable(
  "project_membership_period",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    ...startColumns(),
    ...endColumns(),
    ...endSourceColumn(),
    ...spanColumn(),
    ...provenanceColumns(),
  },
  (table) => [
    unique("project_membership_period_scope_key").on(table.id, table.memberId, table.projectId),
    uniqueIndex("project_membership_period_ongoing_idx")
      .on(table.memberId, table.projectId)
      .where(sql`${table.endState} = 'ongoing'`),
    index("project_membership_period_project_idx").on(table.projectId, table.memberId),
    ...membershipChecks("project_membership_period"),
  ],
);

export const projectRolePeriod = pgTable(
  "project_role_period",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipPeriodId: uuid("membership_period_id").notNull(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    role: projectRole("role").notNull(),
    ...startColumns(),
    ...endColumns(),
    ...endSourceColumn(),
    ...spanColumn(),
    ...provenanceColumns(),
  },
  (table) => [
    foreignKey({
      name: "project_role_period_parent_fk",
      columns: [table.membershipPeriodId, table.memberId, table.projectId],
      foreignColumns: [
        projectMembershipPeriod.id,
        projectMembershipPeriod.memberId,
        projectMembershipPeriod.projectId,
      ],
    }),
    uniqueIndex("project_role_period_ongoing_idx")
      .on(table.membershipPeriodId)
      .where(sql`${table.endState} = 'ongoing'`),
    index("project_role_period_member_idx").on(table.memberId, table.projectId),
    ...membershipChecks("project_role_period"),
  ],
);

export const position = pgTable(
  "position",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    teamId: uuid("team_id").references(() => team.id),
    seatLimit: integer("seat_limit"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => member.personId),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("position_active_title_idx")
      .on(sql`lower(${table.title})`)
      .where(sql`${table.archivedAt} IS NULL`),
    check("position_title_check", sql`btrim(${table.title}) <> ''`),
    check("position_seat_limit_check", sql`${table.seatLimit} IS NULL OR ${table.seatLimit} > 0`),
  ],
);

export const positionAppointment = pgTable(
  "position_appointment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    positionId: uuid("position_id")
      .notNull()
      .references(() => position.id),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    titleAtAppointment: text("title_at_appointment").notNull(),
    ...startColumns(),
    ...endColumns(),
    ...spanColumn(),
    ...provenanceColumns(),
  },
  (table) => [
    uniqueIndex("position_appointment_ongoing_idx")
      .on(table.memberId, table.positionId)
      .where(sql`${table.endState} = 'ongoing'`),
    index("position_appointment_position_idx").on(table.positionId),
    index("position_appointment_member_idx").on(table.memberId),
    ...checksFor("position_appointment", [
      sql.raw("(source = 'manual')"),
      sql.raw("(btrim(title_at_appointment) <> '')"),
    ]),
  ],
);

export const memberLifecycleTransition = pgTable(
  "member_lifecycle_transition",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.personId),
    stage: lifecycleStage("stage").notNull(),
    effectivePrecision: boundaryPrecision("effective_precision").notNull(),
    effectiveDate: date("effective_date"),
    effectiveYear: smallint("effective_year"),
    effectiveSeason: academicSeason("effective_season"),
    source: historySource("source").notNull(),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => member.personId),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    correctedBy: uuid("corrected_by").references(() => member.personId),
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
  },
  (table) => [
    index("member_lifecycle_transition_member_idx").on(table.memberId),
    check(
      "member_lifecycle_transition_effective_check",
      sql.raw(`(effective_precision = 'day' AND effective_date IS NOT NULL AND effective_year IS NULL AND effective_season IS NULL)
 OR (effective_precision = 'semester' AND effective_date IS NULL AND effective_year BETWEEN 1990 AND 2100 AND effective_season IS NOT NULL)`),
    ),
    check("member_lifecycle_transition_source_check", sql.raw("source = 'manual'")),
  ],
);

export const memberProfile = pgTable(
  "member_profile",
  {
    memberId: uuid("member_id")
      .primaryKey()
      .references(() => member.personId),
    cohortYear: smallint("cohort_year"),
    cohortSeason: academicSeason("cohort_season"),
    graduationYear: smallint("graduation_year"),
    graduationSeason: academicSeason("graduation_season"),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => member.personId),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "member_profile_cohort_check",
      sql`(${table.cohortYear} IS NULL) = (${table.cohortSeason} IS NULL) AND (${table.cohortYear} IS NULL OR ${table.cohortYear} BETWEEN 1990 AND 2100)`,
    ),
    check(
      "member_profile_graduation_check",
      sql`(${table.graduationYear} IS NULL) = (${table.graduationSeason} IS NULL) AND (${table.graduationYear} IS NULL OR ${table.graduationYear} BETWEEN 1990 AND 2100)`,
    ),
  ],
);
