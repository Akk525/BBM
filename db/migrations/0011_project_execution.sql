CREATE TYPE "public"."milestone_status" AS ENUM('planned', 'in_progress', 'blocked', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."outcome_category" AS ENUM('prototype_completed', 'deployment', 'research_deliverable', 'educational_deliverable', 'hackathon_submission', 'partner_adoption', 'discontinued_initiative', 'other');--> statement-breakpoint
CREATE TABLE "project_milestone" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"status" "milestone_status" DEFAULT 'planned' NOT NULL,
	"target_date" date,
	"completed_at" timestamp with time zone,
	"position" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "project_milestone_project_id_key" UNIQUE("project_id","id"),
	CONSTRAINT "project_milestone_title_nonempty" CHECK (length(trim("project_milestone"."title")) > 0),
	CONSTRAINT "project_milestone_position_nonnegative" CHECK ("project_milestone"."position" >= 0),
	CONSTRAINT "project_milestone_completion" CHECK (
      ("project_milestone"."status" = 'completed') = ("project_milestone"."completed_at" is not null)
      and ("project_milestone"."completed_at" is null or "project_milestone"."completed_at" between "project_milestone"."created_at" and "project_milestone"."updated_at")
    ),
	CONSTRAINT "project_milestone_dates" CHECK (
      "project_milestone"."updated_at" >= "project_milestone"."created_at"
      and ("project_milestone"."archived_at" is null or "project_milestone"."archived_at" between "project_milestone"."created_at" and "project_milestone"."updated_at")
    )
);
--> statement-breakpoint
CREATE TABLE "project_milestone_task" (
	"project_id" uuid NOT NULL,
	"milestone_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_milestone_task_project_id_milestone_id_task_id_pk" PRIMARY KEY("project_id","milestone_id","task_id")
);
--> statement-breakpoint
CREATE TABLE "project_outcome" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"category" "outcome_category" NOT NULL,
	"description" text NOT NULL,
	"outcome_date" date NOT NULL,
	"recorded_by" uuid NOT NULL,
	"evidence_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_outcome_description_nonempty" CHECK (length(trim("project_outcome"."description")) > 0),
	CONSTRAINT "project_outcome_evidence_http" CHECK ("project_outcome"."evidence_url" ~ '^https?://[^[:space:]]+$'),
	CONSTRAINT "project_outcome_dates" CHECK ("project_outcome"."updated_at" >= "project_outcome"."created_at")
);
--> statement-breakpoint
CREATE TABLE "project_update" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"summary" text NOT NULL,
	"blockers" text,
	"next_steps" text,
	"period_start" date,
	"period_end" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_update_summary_nonempty" CHECK (length(trim("project_update"."summary")) > 0),
	CONSTRAINT "project_update_period" CHECK (
      ("project_update"."period_start" is null and "project_update"."period_end" is null)
      or ("project_update"."period_start" is not null and "project_update"."period_end" is not null and "project_update"."period_start" <= "project_update"."period_end")
    ),
	CONSTRAINT "project_update_dates" CHECK ("project_update"."updated_at" >= "project_update"."created_at")
);
--> statement-breakpoint
ALTER TABLE "project_milestone" ADD CONSTRAINT "project_milestone_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestone" ADD CONSTRAINT "project_milestone_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestone_task" ADD CONSTRAINT "project_milestone_task_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestone_task" ADD CONSTRAINT "project_milestone_task_milestone_fk" FOREIGN KEY ("project_id","milestone_id") REFERENCES "public"."project_milestone"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_project_id_key" UNIQUE("project_id","id");--> statement-breakpoint
ALTER TABLE "project_milestone_task" ADD CONSTRAINT "project_milestone_task_task_fk" FOREIGN KEY ("project_id","task_id") REFERENCES "public"."project_task"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_outcome" ADD CONSTRAINT "project_outcome_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_outcome" ADD CONSTRAINT "project_outcome_recorded_by_member_person_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_update" ADD CONSTRAINT "project_update_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_update" ADD CONSTRAINT "project_update_author_id_member_person_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_milestone_order_idx" ON "project_milestone" USING btree ("project_id","position","id");--> statement-breakpoint
CREATE INDEX "project_milestone_task_task_idx" ON "project_milestone_task" USING btree ("project_id","task_id");--> statement-breakpoint
CREATE INDEX "project_outcome_chronology_idx" ON "project_outcome" USING btree ("project_id","outcome_date" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "project_update_chronology_idx" ON "project_update" USING btree ("project_id","reported_at" DESC NULLS LAST,"id" DESC NULLS LAST);
