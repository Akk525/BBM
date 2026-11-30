CREATE TYPE "public"."board_task_visibility" AS ENUM('restricted', 'published');--> statement-breakpoint
CREATE TYPE "public"."meeting_kind" AS ENUM('vertical', 'board');--> statement-breakpoint
CREATE TYPE "public"."meeting_status" AS ENUM('scheduled', 'held', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."attendance_status" AS ENUM('present', 'remote', 'excused', 'absent');--> statement-breakpoint
CREATE TABLE "meeting_task_review" (
	"meeting_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"status_at_review" "task_status" NOT NULL,
	"reviewed_by" uuid NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meeting_task_review_meeting_id_task_id_pk" PRIMARY KEY("meeting_id","task_id")
);
--> statement-breakpoint
CREATE TABLE "workspace_meeting_attendee" (
	"meeting_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"status" "attendance_status" DEFAULT 'present' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_meeting_attendee_meeting_id_member_id_pk" PRIMARY KEY("meeting_id","member_id")
);
--> statement-breakpoint
CREATE TABLE "workspace_meeting_project" (
	"meeting_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_meeting_project_meeting_id_project_id_pk" PRIMARY KEY("meeting_id","project_id")
);
--> statement-breakpoint
CREATE TABLE "workspace_meeting_team" (
	"meeting_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_meeting_team_meeting_id_team_id_pk" PRIMARY KEY("meeting_id","team_id")
);
--> statement-breakpoint
ALTER TABLE "workspace_meeting" ALTER COLUMN "team_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN "board_visibility" "board_task_visibility";--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN "published_by" uuid;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD COLUMN "decided_on" date;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD COLUMN "supersedes_decision_id" uuid;--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD COLUMN "kind" "meeting_kind" DEFAULT 'vertical' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD COLUMN "agenda" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD COLUMN "status" "meeting_status";--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD COLUMN "minutes_url" text;--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD COLUMN "minutes_section_url" text;--> statement-breakpoint
ALTER TABLE "meeting_task_review" ADD CONSTRAINT "meeting_task_review_meeting_id_workspace_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."workspace_meeting"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_task_review" ADD CONSTRAINT "meeting_task_review_task_id_project_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."project_task"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_task_review" ADD CONSTRAINT "meeting_task_review_reviewed_by_member_person_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_attendee" ADD CONSTRAINT "workspace_meeting_attendee_meeting_id_workspace_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."workspace_meeting"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_attendee" ADD CONSTRAINT "workspace_meeting_attendee_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_attendee" ADD CONSTRAINT "workspace_meeting_attendee_recorded_by_member_person_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_project" ADD CONSTRAINT "workspace_meeting_project_meeting_id_workspace_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."workspace_meeting"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_project" ADD CONSTRAINT "workspace_meeting_project_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_project" ADD CONSTRAINT "workspace_meeting_project_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_team" ADD CONSTRAINT "workspace_meeting_team_meeting_id_workspace_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."workspace_meeting"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_team" ADD CONSTRAINT "workspace_meeting_team_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting_team" ADD CONSTRAINT "workspace_meeting_team_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meeting_task_review_task_idx" ON "meeting_task_review" USING btree ("task_id","meeting_id");--> statement-breakpoint
CREATE INDEX "workspace_meeting_attendee_member_idx" ON "workspace_meeting_attendee" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "workspace_meeting_project_project_idx" ON "workspace_meeting_project" USING btree ("project_id","meeting_id");--> statement-breakpoint
CREATE INDEX "workspace_meeting_team_team_idx" ON "workspace_meeting_team" USING btree ("team_id","meeting_id");--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_published_by_member_person_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD CONSTRAINT "workspace_decision_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD CONSTRAINT "workspace_decision_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD CONSTRAINT "workspace_decision_supersedes_decision_id_workspace_decision_id_fk" FOREIGN KEY ("supersedes_decision_id") REFERENCES "public"."workspace_decision"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_task_meeting_idx" ON "project_task" USING btree ("meeting_id");--> statement-breakpoint
CREATE INDEX "workspace_meeting_kind_date_idx" ON "workspace_meeting" USING btree ("kind","held_at");--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD CONSTRAINT "workspace_decision_supersedes_unique" UNIQUE("supersedes_decision_id");--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "task_board_visibility_origin" CHECK ("project_task"."board_visibility" is null or "project_task"."meeting_id" is not null);--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "task_board_publication_consistent" CHECK (("project_task"."board_visibility" is not distinct from 'published' and "project_task"."published_at" is not null and "project_task"."published_by" is not null) or ("project_task"."board_visibility" is distinct from 'published' and "project_task"."published_at" is null and "project_task"."published_by" is null));--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD CONSTRAINT "workspace_decision_not_self_superseding" CHECK ("workspace_decision"."supersedes_decision_id" is null or "workspace_decision"."supersedes_decision_id" <> "workspace_decision"."id");--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD CONSTRAINT "workspace_meeting_kind_scope" CHECK (("workspace_meeting"."kind" = 'vertical' and "workspace_meeting"."team_id" is not null and "workspace_meeting"."status" is null) or ("workspace_meeting"."kind" = 'board' and "workspace_meeting"."team_id" is null and "workspace_meeting"."status" is not null));--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD CONSTRAINT "workspace_meeting_minutes_http_url" CHECK ("workspace_meeting"."minutes_url" is null or "workspace_meeting"."minutes_url" ~ '^https?://');--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD CONSTRAINT "workspace_meeting_section_http_url" CHECK ("workspace_meeting"."minutes_section_url" is null or "workspace_meeting"."minutes_section_url" ~ '^https?://');--> statement-breakpoint
-- Handwritten Slice 04 integrity triggers. Drizzle has no schema-builder representation
-- for these cross-row rules; retain them when this provisional migration is regenerated.
CREATE FUNCTION "public"."workspace_meeting_kind_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind IS DISTINCT FROM OLD.kind OR NEW.team_id IS DISTINCT FROM OLD.team_id THEN
    RAISE EXCEPTION 'Meeting confidentiality scope is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER workspace_meeting_kind_guard BEFORE UPDATE OF kind, team_id ON "workspace_meeting"
FOR EACH ROW EXECUTE FUNCTION "public"."workspace_meeting_kind_immutable"();
--> statement-breakpoint
CREATE FUNCTION "public"."project_task_board_origin_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  origin_kind "public"."meeting_kind";
BEGIN
  IF TG_OP = 'INSERT' AND NEW.board_visibility = 'published' THEN
    RAISE EXCEPTION 'Board action items must start restricted' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.board_visibility IS NULL AND NEW.board_visibility IS NOT NULL THEN
    RAISE EXCEPTION 'Existing tasks cannot acquire board provenance' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.board_visibility IS NOT NULL THEN
    IF NEW.meeting_id IS DISTINCT FROM OLD.meeting_id THEN
      RAISE EXCEPTION 'Board-origin task provenance is immutable' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.board_visibility = 'published' THEN
      IF NEW.board_visibility IS DISTINCT FROM 'published' THEN
        RAISE EXCEPTION 'Published board tasks cannot return to restricted visibility' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.published_at IS DISTINCT FROM OLD.published_at OR NEW.published_by IS DISTINCT FROM OLD.published_by THEN
        RAISE EXCEPTION 'Board publication metadata is immutable' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  IF NEW.meeting_id IS NOT NULL THEN
    SELECT kind INTO origin_kind FROM "public"."workspace_meeting" WHERE id = NEW.meeting_id;
    IF origin_kind = 'board' AND NEW.board_visibility IS NULL THEN
      RAISE EXCEPTION 'Board-origin tasks require board visibility' USING ERRCODE = 'check_violation';
    END IF;
    IF origin_kind = 'vertical' AND NEW.board_visibility IS NOT NULL THEN
      RAISE EXCEPTION 'Vertical-meeting tasks cannot carry board visibility' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER project_task_board_origin_check BEFORE INSERT OR UPDATE OF meeting_id, board_visibility, published_at, published_by ON "project_task"
FOR EACH ROW EXECUTE FUNCTION "public"."project_task_board_origin_guard"();
--> statement-breakpoint
CREATE FUNCTION "public"."workspace_decision_lineage_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  current_meeting "public"."workspace_meeting"%ROWTYPE;
  previous_meeting "public"."workspace_meeting"%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.meeting_id IS DISTINCT FROM OLD.meeting_id THEN
      RAISE EXCEPTION 'Decision origin meeting is immutable' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.supersedes_decision_id IS DISTINCT FROM OLD.supersedes_decision_id THEN
      RAISE EXCEPTION 'Decision supersession is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.supersedes_decision_id IS NOT NULL THEN
    SELECT m.* INTO current_meeting FROM "public"."workspace_meeting" m WHERE m.id = NEW.meeting_id;
    SELECT m.* INTO previous_meeting FROM "public"."workspace_meeting" m
      JOIN "public"."workspace_decision" d ON d.meeting_id = m.id
      WHERE d.id = NEW.supersedes_decision_id;
    IF current_meeting.kind IS DISTINCT FROM previous_meeting.kind
      OR current_meeting.team_id IS DISTINCT FROM previous_meeting.team_id THEN
      RAISE EXCEPTION 'A decision may supersede only a decision with the same confidentiality scope' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER workspace_decision_lineage_check BEFORE INSERT OR UPDATE OF meeting_id, supersedes_decision_id ON "workspace_decision"
FOR EACH ROW EXECUTE FUNCTION "public"."workspace_decision_lineage_guard"();
--> statement-breakpoint
CREATE FUNCTION "public"."meeting_task_review_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "public"."workspace_meeting" WHERE id = NEW.meeting_id AND kind = 'board') THEN
    RAISE EXCEPTION 'Task reviews are recorded on board meetings' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "public"."project_task" WHERE id = NEW.task_id AND meeting_id = NEW.meeting_id) THEN
    RAISE EXCEPTION 'A task is not reviewed in its originating meeting' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "public"."project_task" t
    JOIN "public"."workspace_meeting" origin ON origin.id = t.meeting_id
    JOIN "public"."workspace_meeting" current_meeting ON current_meeting.id = NEW.meeting_id
    WHERE t.id = NEW.task_id AND origin.held_at >= current_meeting.held_at
  ) OR NOT EXISTS (
    SELECT 1 FROM "public"."workspace_meeting" current_meeting
    JOIN "public"."project_task" t ON t.id = NEW.task_id
    WHERE current_meeting.id = NEW.meeting_id AND (
      EXISTS (SELECT 1 FROM "public"."workspace_meeting" origin
        WHERE origin.id = t.meeting_id AND origin.held_at < current_meeting.held_at)
      OR EXISTS (SELECT 1 FROM "public"."meeting_task_review" r
        JOIN "public"."workspace_meeting" earlier ON earlier.id = r.meeting_id
        WHERE r.task_id = t.id AND earlier.held_at < current_meeting.held_at)
    )
  ) THEN
    RAISE EXCEPTION 'Task reviews require an earlier origin or review' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER meeting_task_review_check BEFORE INSERT OR UPDATE ON "meeting_task_review"
FOR EACH ROW EXECUTE FUNCTION "public"."meeting_task_review_guard"();

--> statement-breakpoint
CREATE FUNCTION "public"."project_milestone_task_visibility_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  visibility "public"."board_task_visibility";
BEGIN
  SELECT board_visibility INTO visibility FROM "public"."project_task"
    WHERE id = NEW.task_id AND project_id = NEW.project_id FOR SHARE;
  IF visibility = 'restricted' THEN
    RAISE EXCEPTION 'Task is unavailable for milestone association' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER project_milestone_task_visibility_check
BEFORE INSERT OR UPDATE OF project_id, task_id ON "project_milestone_task"
FOR EACH ROW EXECUTE FUNCTION "public"."project_milestone_task_visibility_guard"();
