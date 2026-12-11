-- Corrective 0013 (Slice 05 corrective implementation). A database that applied the provisional,
-- rejected 0013 already holds these tables and must be rebuilt from a 0012 database: it is never
-- treated as containing this migration, nor upgraded in place.
DO $$
BEGIN
  IF to_regclass('"public"."team_membership_period"') IS NOT NULL THEN
    RAISE EXCEPTION 'Slice 05 history tables already exist (provisional 0013). Restore a 0012 database before applying the corrected 0013.';
  END IF;
END $$;
--> statement-breakpoint
-- Slice 05 handwritten prelude. btree_gist is a trusted extension (PostgreSQL 13+); the database
-- owner can create it. It is installed in public so replay schemas resolve its operator classes.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
--> statement-breakpoint
CREATE TYPE "public"."academic_season" AS ENUM('spring', 'summer', 'fall');--> statement-breakpoint
CREATE TYPE "public"."boundary_precision" AS ENUM('instant', 'day', 'semester', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."history_source" AS ENUM('live', 'migration', 'manual');--> statement-breakpoint
CREATE TYPE "public"."lifecycle_stage" AS ENUM('new', 'active', 'inactive', 'alumni');--> statement-breakpoint
CREATE TYPE "public"."period_end_state" AS ENUM('ongoing', 'ended');--> statement-breakpoint
-- Temporal semantics (spec section 2). Semester windows are internal validation conventions in
-- America/Indiana/Indianapolis, not Purdue calendar dates. Declared IMMUTABLE for generated
-- columns; a tzdata change to this zone requires regenerating certain_span (see the report).
CREATE FUNCTION "public"."progression_lower"(p "public"."boundary_precision", a timestamptz, d date, y smallint, s "public"."academic_season")
RETURNS timestamptz LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE p
    WHEN 'instant' THEN a
    WHEN 'day' THEN timezone('America/Indiana/Indianapolis', d::timestamp)
    WHEN 'semester' THEN timezone('America/Indiana/Indianapolis', make_date(y, CASE s WHEN 'spring' THEN 1 WHEN 'summer' THEN 6 ELSE 8 END, CASE s WHEN 'fall' THEN 16 ELSE 1 END)::timestamp)
    ELSE NULL END
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."progression_upper"(p "public"."boundary_precision", a timestamptz, d date, y smallint, s "public"."academic_season")
RETURNS timestamptz LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE p
    WHEN 'instant' THEN a
    WHEN 'day' THEN timezone('America/Indiana/Indianapolis', (d + 1)::timestamp)
    WHEN 'semester' THEN timezone('America/Indiana/Indianapolis', CASE s
      WHEN 'spring' THEN make_date(y, 6, 1)
      WHEN 'summer' THEN make_date(y, 8, 16)
      ELSE make_date(y + 1, 1, 1) END::timestamp)
    ELSE NULL END
$$;
--> statement-breakpoint
-- Certain core [upper(start), lower(end)). NULL when a needed boundary is unknown (never an
-- unbounded range); 'empty' when the boundaries leave no certain moment; unbounded above only
-- for a genuinely ongoing interval.
CREATE FUNCTION "public"."progression_certain_core"(
  sp "public"."boundary_precision", sa timestamptz, sd date, sy smallint, ss "public"."academic_season",
  es "public"."period_end_state",
  ep "public"."boundary_precision", ea timestamptz, ed date, ey smallint, ese "public"."academic_season")
RETURNS tstzrange LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN starts.latest IS NULL THEN NULL
    WHEN es = 'ongoing' THEN tstzrange(starts.latest, NULL, '[)')
    WHEN ends.earliest IS NULL THEN NULL
    WHEN starts.latest < ends.earliest THEN tstzrange(starts.latest, ends.earliest, '[)')
    ELSE 'empty'::tstzrange END
  FROM (SELECT "public"."progression_upper"(sp, sa, sd, sy, ss) AS latest) starts,
       (SELECT CASE WHEN es = 'ended' THEN "public"."progression_lower"(ep, ea, ed, ey, ese) END AS earliest) ends
$$;
--> statement-breakpoint
-- An end that is definitely not after its start is a contradiction (also rejects zero-length
-- instants). Unknown boundaries and ongoing ends cannot contradict.
CREATE FUNCTION "public"."progression_consistent"(
  sp "public"."boundary_precision", sa timestamptz, sd date, sy smallint, ss "public"."academic_season",
  es "public"."period_end_state",
  ep "public"."boundary_precision", ea timestamptz, ed date, ey smallint, ese "public"."academic_season")
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT es = 'ongoing'
    OR "public"."progression_lower"(sp, sa, sd, sy, ss) IS NULL
    OR "public"."progression_upper"(ep, ea, ed, ey, ese) IS NULL
    OR "public"."progression_lower"(sp, sa, sd, sy, ss) < "public"."progression_upper"(ep, ea, ed, ey, ese)
$$;
--> statement-breakpoint
CREATE TABLE "member_lifecycle_transition" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"stage" "lifecycle_stage" NOT NULL,
	"effective_precision" "boundary_precision" NOT NULL,
	"effective_date" date,
	"effective_year" smallint,
	"effective_season" "academic_season",
	"source" "history_source" NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"corrected_by" uuid,
	"corrected_at" timestamp with time zone,
	CONSTRAINT "member_lifecycle_transition_effective_check" CHECK ((effective_precision = 'day' AND effective_date IS NOT NULL AND effective_year IS NULL AND effective_season IS NULL)
 OR (effective_precision = 'semester' AND effective_date IS NULL AND effective_year BETWEEN 1990 AND 2100 AND effective_season IS NOT NULL)),
	CONSTRAINT "member_lifecycle_transition_source_check" CHECK (source = 'manual')
);
--> statement-breakpoint
CREATE TABLE "member_profile" (
	"member_id" uuid PRIMARY KEY NOT NULL,
	"cohort_year" smallint,
	"cohort_season" "academic_season",
	"graduation_year" smallint,
	"graduation_season" "academic_season",
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_profile_cohort_check" CHECK (("member_profile"."cohort_year" IS NULL) = ("member_profile"."cohort_season" IS NULL) AND ("member_profile"."cohort_year" IS NULL OR "member_profile"."cohort_year" BETWEEN 1990 AND 2100)),
	CONSTRAINT "member_profile_graduation_check" CHECK (("member_profile"."graduation_year" IS NULL) = ("member_profile"."graduation_season" IS NULL) AND ("member_profile"."graduation_year" IS NULL OR "member_profile"."graduation_year" BETWEEN 1990 AND 2100))
);
--> statement-breakpoint
CREATE TABLE "position" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"team_id" uuid,
	"seat_limit" integer,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "position_title_check" CHECK (btrim("position"."title") <> ''),
	CONSTRAINT "position_seat_limit_check" CHECK ("position"."seat_limit" IS NULL OR "position"."seat_limit" > 0)
);
--> statement-breakpoint
CREATE TABLE "position_appointment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"position_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"title_at_appointment" text NOT NULL,
	"start_precision" "boundary_precision" NOT NULL,
	"start_at" timestamp with time zone,
	"start_date" date,
	"start_year" smallint,
	"start_season" "academic_season",
	"end_state" "period_end_state" NOT NULL,
	"end_precision" "boundary_precision",
	"end_at" timestamp with time zone,
	"end_date" date,
	"end_year" smallint,
	"end_season" "academic_season",
	"certain_span" "tstzrange" GENERATED ALWAYS AS ("public"."progression_certain_core"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)) STORED,
	"source" "history_source" NOT NULL,
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"corrected_by" uuid,
	"corrected_at" timestamp with time zone,
	CONSTRAINT "position_appointment_start_shape_check" CHECK (((start_precision = 'instant' AND start_at IS NOT NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'day' AND start_at IS NULL AND start_date IS NOT NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'semester' AND start_at IS NULL AND start_date IS NULL AND start_year BETWEEN 1990 AND 2100 AND start_season IS NOT NULL)
 OR (start_precision = 'unknown' AND start_at IS NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL))),
	CONSTRAINT "position_appointment_end_shape_check" CHECK (((end_state = 'ongoing' AND end_precision IS NULL AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_state = 'ended' AND end_precision IS NOT NULL AND ((end_precision = 'instant' AND end_at IS NOT NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'day' AND end_at IS NULL AND end_date IS NOT NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'semester' AND end_at IS NULL AND end_date IS NULL AND end_year BETWEEN 1990 AND 2100 AND end_season IS NOT NULL)
 OR (end_precision = 'unknown' AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL))))),
	CONSTRAINT "position_appointment_consistent_check" CHECK ("public"."progression_consistent"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)),
	CONSTRAINT "position_appointment_recorder_check" CHECK ((source <> 'manual' OR recorded_by IS NOT NULL)),
	CONSTRAINT "position_appointment_instant_source_check" CHECK ((source = 'live' OR (start_precision <> 'instant' AND end_precision IS DISTINCT FROM 'instant'))),
	CONSTRAINT "position_appointment_instant_range_check" CHECK (((start_at IS NULL OR (start_at >= '1900-01-01 00:00:00+00' AND start_at < '9000-01-01 00:00:00+00')) AND (end_at IS NULL OR (end_at >= '1900-01-01 00:00:00+00' AND end_at < '9000-01-01 00:00:00+00')))),
	CONSTRAINT "position_appointment_rule_1_check" CHECK ((source = 'manual')),
	CONSTRAINT "position_appointment_rule_2_check" CHECK ((btrim(title_at_appointment) <> ''))
);
--> statement-breakpoint
CREATE TABLE "project_membership_period" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"start_precision" "boundary_precision" NOT NULL,
	"start_at" timestamp with time zone,
	"start_date" date,
	"start_year" smallint,
	"start_season" "academic_season",
	"end_state" "period_end_state" NOT NULL,
	"end_precision" "boundary_precision",
	"end_at" timestamp with time zone,
	"end_date" date,
	"end_year" smallint,
	"end_season" "academic_season",
	"end_source" "history_source",
	"certain_span" "tstzrange" GENERATED ALWAYS AS ("public"."progression_certain_core"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)) STORED,
	"source" "history_source" NOT NULL,
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"corrected_by" uuid,
	"corrected_at" timestamp with time zone,
	CONSTRAINT "project_membership_period_scope_key" UNIQUE("id","member_id","project_id"),
	CONSTRAINT "project_membership_period_start_shape_check" CHECK (((start_precision = 'instant' AND start_at IS NOT NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'day' AND start_at IS NULL AND start_date IS NOT NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'semester' AND start_at IS NULL AND start_date IS NULL AND start_year BETWEEN 1990 AND 2100 AND start_season IS NOT NULL)
 OR (start_precision = 'unknown' AND start_at IS NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL))),
	CONSTRAINT "project_membership_period_end_shape_check" CHECK (((end_state = 'ongoing' AND end_precision IS NULL AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_state = 'ended' AND end_precision IS NOT NULL AND ((end_precision = 'instant' AND end_at IS NOT NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'day' AND end_at IS NULL AND end_date IS NOT NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'semester' AND end_at IS NULL AND end_date IS NULL AND end_year BETWEEN 1990 AND 2100 AND end_season IS NOT NULL)
 OR (end_precision = 'unknown' AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL))))),
	CONSTRAINT "project_membership_period_consistent_check" CHECK ("public"."progression_consistent"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)),
	CONSTRAINT "project_membership_period_recorder_check" CHECK ((source <> 'manual' OR recorded_by IS NOT NULL)),
	CONSTRAINT "project_membership_period_instant_source_check" CHECK (((start_precision <> 'instant' OR source = 'live') AND (end_precision IS DISTINCT FROM 'instant' OR COALESCE(end_source, source) = 'live'))),
	CONSTRAINT "project_membership_period_instant_range_check" CHECK (((start_at IS NULL OR (start_at >= '1900-01-01 00:00:00+00' AND start_at < '9000-01-01 00:00:00+00')) AND (end_at IS NULL OR (end_at >= '1900-01-01 00:00:00+00' AND end_at < '9000-01-01 00:00:00+00')))),
	CONSTRAINT "project_membership_period_end_source_check" CHECK ((end_source IS NULL OR (end_source = 'live' AND source = 'migration' AND end_state = 'ended' AND end_precision = 'instant'))),
	CONSTRAINT "project_membership_period_rule_1_check" CHECK ((source <> 'manual' OR end_state = 'ended'))
);
--> statement-breakpoint
CREATE TABLE "project_role_period" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_period_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"role" "project_role" NOT NULL,
	"start_precision" "boundary_precision" NOT NULL,
	"start_at" timestamp with time zone,
	"start_date" date,
	"start_year" smallint,
	"start_season" "academic_season",
	"end_state" "period_end_state" NOT NULL,
	"end_precision" "boundary_precision",
	"end_at" timestamp with time zone,
	"end_date" date,
	"end_year" smallint,
	"end_season" "academic_season",
	"end_source" "history_source",
	"certain_span" "tstzrange" GENERATED ALWAYS AS ("public"."progression_certain_core"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)) STORED,
	"source" "history_source" NOT NULL,
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"corrected_by" uuid,
	"corrected_at" timestamp with time zone,
	CONSTRAINT "project_role_period_start_shape_check" CHECK (((start_precision = 'instant' AND start_at IS NOT NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'day' AND start_at IS NULL AND start_date IS NOT NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'semester' AND start_at IS NULL AND start_date IS NULL AND start_year BETWEEN 1990 AND 2100 AND start_season IS NOT NULL)
 OR (start_precision = 'unknown' AND start_at IS NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL))),
	CONSTRAINT "project_role_period_end_shape_check" CHECK (((end_state = 'ongoing' AND end_precision IS NULL AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_state = 'ended' AND end_precision IS NOT NULL AND ((end_precision = 'instant' AND end_at IS NOT NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'day' AND end_at IS NULL AND end_date IS NOT NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'semester' AND end_at IS NULL AND end_date IS NULL AND end_year BETWEEN 1990 AND 2100 AND end_season IS NOT NULL)
 OR (end_precision = 'unknown' AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL))))),
	CONSTRAINT "project_role_period_consistent_check" CHECK ("public"."progression_consistent"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)),
	CONSTRAINT "project_role_period_recorder_check" CHECK ((source <> 'manual' OR recorded_by IS NOT NULL)),
	CONSTRAINT "project_role_period_instant_source_check" CHECK (((start_precision <> 'instant' OR source = 'live') AND (end_precision IS DISTINCT FROM 'instant' OR COALESCE(end_source, source) = 'live'))),
	CONSTRAINT "project_role_period_instant_range_check" CHECK (((start_at IS NULL OR (start_at >= '1900-01-01 00:00:00+00' AND start_at < '9000-01-01 00:00:00+00')) AND (end_at IS NULL OR (end_at >= '1900-01-01 00:00:00+00' AND end_at < '9000-01-01 00:00:00+00')))),
	CONSTRAINT "project_role_period_end_source_check" CHECK ((end_source IS NULL OR (end_source = 'live' AND source = 'migration' AND end_state = 'ended' AND end_precision = 'instant'))),
	CONSTRAINT "project_role_period_rule_1_check" CHECK ((source <> 'manual' OR end_state = 'ended'))
);
--> statement-breakpoint
CREATE TABLE "team_membership_period" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"start_precision" "boundary_precision" NOT NULL,
	"start_at" timestamp with time zone,
	"start_date" date,
	"start_year" smallint,
	"start_season" "academic_season",
	"end_state" "period_end_state" NOT NULL,
	"end_precision" "boundary_precision",
	"end_at" timestamp with time zone,
	"end_date" date,
	"end_year" smallint,
	"end_season" "academic_season",
	"end_source" "history_source",
	"certain_span" "tstzrange" GENERATED ALWAYS AS ("public"."progression_certain_core"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)) STORED,
	"source" "history_source" NOT NULL,
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"corrected_by" uuid,
	"corrected_at" timestamp with time zone,
	CONSTRAINT "team_membership_period_scope_key" UNIQUE("id","member_id","team_id"),
	CONSTRAINT "team_membership_period_start_shape_check" CHECK (((start_precision = 'instant' AND start_at IS NOT NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'day' AND start_at IS NULL AND start_date IS NOT NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'semester' AND start_at IS NULL AND start_date IS NULL AND start_year BETWEEN 1990 AND 2100 AND start_season IS NOT NULL)
 OR (start_precision = 'unknown' AND start_at IS NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL))),
	CONSTRAINT "team_membership_period_end_shape_check" CHECK (((end_state = 'ongoing' AND end_precision IS NULL AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_state = 'ended' AND end_precision IS NOT NULL AND ((end_precision = 'instant' AND end_at IS NOT NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'day' AND end_at IS NULL AND end_date IS NOT NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'semester' AND end_at IS NULL AND end_date IS NULL AND end_year BETWEEN 1990 AND 2100 AND end_season IS NOT NULL)
 OR (end_precision = 'unknown' AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL))))),
	CONSTRAINT "team_membership_period_consistent_check" CHECK ("public"."progression_consistent"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)),
	CONSTRAINT "team_membership_period_recorder_check" CHECK ((source <> 'manual' OR recorded_by IS NOT NULL)),
	CONSTRAINT "team_membership_period_instant_source_check" CHECK (((start_precision <> 'instant' OR source = 'live') AND (end_precision IS DISTINCT FROM 'instant' OR COALESCE(end_source, source) = 'live'))),
	CONSTRAINT "team_membership_period_instant_range_check" CHECK (((start_at IS NULL OR (start_at >= '1900-01-01 00:00:00+00' AND start_at < '9000-01-01 00:00:00+00')) AND (end_at IS NULL OR (end_at >= '1900-01-01 00:00:00+00' AND end_at < '9000-01-01 00:00:00+00')))),
	CONSTRAINT "team_membership_period_end_source_check" CHECK ((end_source IS NULL OR (end_source = 'live' AND source = 'migration' AND end_state = 'ended' AND end_precision = 'instant'))),
	CONSTRAINT "team_membership_period_rule_1_check" CHECK ((source <> 'manual' OR end_state = 'ended'))
);
--> statement-breakpoint
CREATE TABLE "team_role_period" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_period_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"role" "team_role" NOT NULL,
	"start_precision" "boundary_precision" NOT NULL,
	"start_at" timestamp with time zone,
	"start_date" date,
	"start_year" smallint,
	"start_season" "academic_season",
	"end_state" "period_end_state" NOT NULL,
	"end_precision" "boundary_precision",
	"end_at" timestamp with time zone,
	"end_date" date,
	"end_year" smallint,
	"end_season" "academic_season",
	"end_source" "history_source",
	"certain_span" "tstzrange" GENERATED ALWAYS AS ("public"."progression_certain_core"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)) STORED,
	"source" "history_source" NOT NULL,
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"corrected_by" uuid,
	"corrected_at" timestamp with time zone,
	CONSTRAINT "team_role_period_start_shape_check" CHECK (((start_precision = 'instant' AND start_at IS NOT NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'day' AND start_at IS NULL AND start_date IS NOT NULL AND start_year IS NULL AND start_season IS NULL)
 OR (start_precision = 'semester' AND start_at IS NULL AND start_date IS NULL AND start_year BETWEEN 1990 AND 2100 AND start_season IS NOT NULL)
 OR (start_precision = 'unknown' AND start_at IS NULL AND start_date IS NULL AND start_year IS NULL AND start_season IS NULL))),
	CONSTRAINT "team_role_period_end_shape_check" CHECK (((end_state = 'ongoing' AND end_precision IS NULL AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_state = 'ended' AND end_precision IS NOT NULL AND ((end_precision = 'instant' AND end_at IS NOT NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'day' AND end_at IS NULL AND end_date IS NOT NULL AND end_year IS NULL AND end_season IS NULL)
 OR (end_precision = 'semester' AND end_at IS NULL AND end_date IS NULL AND end_year BETWEEN 1990 AND 2100 AND end_season IS NOT NULL)
 OR (end_precision = 'unknown' AND end_at IS NULL AND end_date IS NULL AND end_year IS NULL AND end_season IS NULL))))),
	CONSTRAINT "team_role_period_consistent_check" CHECK ("public"."progression_consistent"(start_precision, start_at, start_date, start_year, start_season, end_state, end_precision, end_at, end_date, end_year, end_season)),
	CONSTRAINT "team_role_period_recorder_check" CHECK ((source <> 'manual' OR recorded_by IS NOT NULL)),
	CONSTRAINT "team_role_period_instant_source_check" CHECK (((start_precision <> 'instant' OR source = 'live') AND (end_precision IS DISTINCT FROM 'instant' OR COALESCE(end_source, source) = 'live'))),
	CONSTRAINT "team_role_period_instant_range_check" CHECK (((start_at IS NULL OR (start_at >= '1900-01-01 00:00:00+00' AND start_at < '9000-01-01 00:00:00+00')) AND (end_at IS NULL OR (end_at >= '1900-01-01 00:00:00+00' AND end_at < '9000-01-01 00:00:00+00')))),
	CONSTRAINT "team_role_period_end_source_check" CHECK ((end_source IS NULL OR (end_source = 'live' AND source = 'migration' AND end_state = 'ended' AND end_precision = 'instant'))),
	CONSTRAINT "team_role_period_rule_1_check" CHECK ((source <> 'manual' OR end_state = 'ended'))
);
--> statement-breakpoint
ALTER TABLE "member_lifecycle_transition" ADD CONSTRAINT "member_lifecycle_transition_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_lifecycle_transition" ADD CONSTRAINT "member_lifecycle_transition_recorded_by_member_person_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_lifecycle_transition" ADD CONSTRAINT "member_lifecycle_transition_corrected_by_member_person_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_profile" ADD CONSTRAINT "member_profile_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_profile" ADD CONSTRAINT "member_profile_updated_by_member_person_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position" ADD CONSTRAINT "position_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position" ADD CONSTRAINT "position_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_position_id_position_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."position"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_recorded_by_member_person_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_corrected_by_member_person_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_membership_period" ADD CONSTRAINT "project_membership_period_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_membership_period" ADD CONSTRAINT "project_membership_period_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_membership_period" ADD CONSTRAINT "project_membership_period_recorded_by_member_person_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_membership_period" ADD CONSTRAINT "project_membership_period_corrected_by_member_person_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_role_period" ADD CONSTRAINT "project_role_period_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_role_period" ADD CONSTRAINT "project_role_period_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_role_period" ADD CONSTRAINT "project_role_period_recorded_by_member_person_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_role_period" ADD CONSTRAINT "project_role_period_corrected_by_member_person_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_role_period" ADD CONSTRAINT "project_role_period_parent_fk" FOREIGN KEY ("membership_period_id","member_id","project_id") REFERENCES "public"."project_membership_period"("id","member_id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_membership_period" ADD CONSTRAINT "team_membership_period_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_membership_period" ADD CONSTRAINT "team_membership_period_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_membership_period" ADD CONSTRAINT "team_membership_period_recorded_by_member_person_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_membership_period" ADD CONSTRAINT "team_membership_period_corrected_by_member_person_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_role_period" ADD CONSTRAINT "team_role_period_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_role_period" ADD CONSTRAINT "team_role_period_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_role_period" ADD CONSTRAINT "team_role_period_recorded_by_member_person_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_role_period" ADD CONSTRAINT "team_role_period_corrected_by_member_person_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_role_period" ADD CONSTRAINT "team_role_period_parent_fk" FOREIGN KEY ("membership_period_id","member_id","team_id") REFERENCES "public"."team_membership_period"("id","member_id","team_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "member_lifecycle_transition_member_idx" ON "member_lifecycle_transition" USING btree ("member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "position_active_title_idx" ON "position" USING btree (lower("title")) WHERE "position"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "position_appointment_ongoing_idx" ON "position_appointment" USING btree ("member_id","position_id") WHERE "position_appointment"."end_state" = 'ongoing';--> statement-breakpoint
CREATE INDEX "position_appointment_position_idx" ON "position_appointment" USING btree ("position_id");--> statement-breakpoint
CREATE INDEX "position_appointment_member_idx" ON "position_appointment" USING btree ("member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_membership_period_ongoing_idx" ON "project_membership_period" USING btree ("member_id","project_id") WHERE "project_membership_period"."end_state" = 'ongoing';--> statement-breakpoint
CREATE INDEX "project_membership_period_project_idx" ON "project_membership_period" USING btree ("project_id","member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_role_period_ongoing_idx" ON "project_role_period" USING btree ("membership_period_id") WHERE "project_role_period"."end_state" = 'ongoing';--> statement-breakpoint
CREATE INDEX "project_role_period_member_idx" ON "project_role_period" USING btree ("member_id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "team_membership_period_ongoing_idx" ON "team_membership_period" USING btree ("member_id","team_id") WHERE "team_membership_period"."end_state" = 'ongoing';--> statement-breakpoint
CREATE INDEX "team_membership_period_team_idx" ON "team_membership_period" USING btree ("team_id","member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "team_role_period_ongoing_idx" ON "team_role_period" USING btree ("membership_period_id") WHERE "team_role_period"."end_state" = 'ongoing';--> statement-breakpoint
CREATE INDEX "team_role_period_member_idx" ON "team_role_period" USING btree ("member_id","team_id");--> statement-breakpoint
-- Definite overlaps are rejected only between certain cores. NULL and empty cores never overlap,
-- so possible-but-uncertain historical overlaps remain permitted (spec section 2.4).
ALTER TABLE "team_membership_period" ADD CONSTRAINT "team_membership_period_no_definite_overlap"
  EXCLUDE USING gist ("member_id" WITH =, "team_id" WITH =, "certain_span" WITH &&) WHERE ("certain_span" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "team_role_period" ADD CONSTRAINT "team_role_period_no_definite_overlap"
  EXCLUDE USING gist ("member_id" WITH =, "team_id" WITH =, "certain_span" WITH &&) WHERE ("certain_span" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "project_membership_period" ADD CONSTRAINT "project_membership_period_no_definite_overlap"
  EXCLUDE USING gist ("member_id" WITH =, "project_id" WITH =, "certain_span" WITH &&) WHERE ("certain_span" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "project_role_period" ADD CONSTRAINT "project_role_period_no_definite_overlap"
  EXCLUDE USING gist ("member_id" WITH =, "project_id" WITH =, "certain_span" WITH &&) WHERE ("certain_span" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_no_definite_overlap"
  EXCLUDE USING gist ("member_id" WITH =, "position_id" WITH =, "certain_span" WITH &&) WHERE ("certain_span" IS NOT NULL);
--> statement-breakpoint
-- Backfill (spec section 3.1). joined_at evidences membership commencement only; the current role
-- was observed at migration time and its start stays unknown. Nothing else is inferred.
INSERT INTO "team_membership_period" ("member_id", "team_id", "start_precision", "start_date", "end_state", "source")
SELECT tm."member_id", tm."team_id", 'day', (tm."joined_at" AT TIME ZONE 'America/Indiana/Indianapolis')::date, 'ongoing', 'migration'
FROM "team_membership" tm;
--> statement-breakpoint
INSERT INTO "team_role_period" ("membership_period_id", "member_id", "team_id", "role", "start_precision", "end_state", "source")
SELECT p."id", p."member_id", p."team_id", tm."role", 'unknown', 'ongoing', 'migration'
FROM "team_membership_period" p
JOIN "team_membership" tm ON tm."member_id" = p."member_id" AND tm."team_id" = p."team_id"
WHERE p."source" = 'migration';
--> statement-breakpoint
INSERT INTO "project_membership_period" ("member_id", "project_id", "start_precision", "start_date", "end_state", "source")
SELECT pm."member_id", pm."project_id", 'day', (pm."joined_at" AT TIME ZONE 'America/Indiana/Indianapolis')::date, 'ongoing', 'migration'
FROM "project_membership" pm;
--> statement-breakpoint
INSERT INTO "project_role_period" ("membership_period_id", "member_id", "project_id", "role", "start_precision", "end_state", "source")
SELECT p."id", p."member_id", p."project_id", pm."role", 'unknown', 'ongoing', 'migration'
FROM "project_membership_period" p
JOIN "project_membership" pm ON pm."member_id" = p."member_id" AND pm."project_id" = p."project_id"
WHERE p."source" = 'migration';
