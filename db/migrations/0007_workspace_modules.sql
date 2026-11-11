CREATE TYPE "public"."task_priority" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('todo', 'in_progress', 'in_review', 'done');--> statement-breakpoint
CREATE TABLE "project_task" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"meeting_id" uuid,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"assignee_id" uuid,
	"status" "task_status" DEFAULT 'todo' NOT NULL,
	"priority" "task_priority" DEFAULT 'medium' NOT NULL,
	"due_date" date,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "workspace_decision" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meeting_id" uuid NOT NULL,
	"title" text NOT NULL,
	"rationale" text DEFAULT '' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "workspace_document" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"url" text NOT NULL,
	"kind" text DEFAULT 'other' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "workspace_document_http_url" CHECK ("workspace_document"."url" ~ '^https?://')
);
--> statement-breakpoint
CREATE TABLE "workspace_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "workspace_event_date_order" CHECK ("workspace_event"."ends_at" >= "workspace_event"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "workspace_meeting" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"title" text NOT NULL,
	"held_at" timestamp with time zone NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_meeting_id_workspace_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."workspace_meeting"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_assignee_id_member_person_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD CONSTRAINT "workspace_decision_meeting_id_workspace_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."workspace_meeting"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_decision" ADD CONSTRAINT "workspace_decision_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_document" ADD CONSTRAINT "workspace_document_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_document" ADD CONSTRAINT "workspace_document_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_event" ADD CONSTRAINT "workspace_event_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_event" ADD CONSTRAINT "workspace_event_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD CONSTRAINT "workspace_meeting_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_meeting" ADD CONSTRAINT "workspace_meeting_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_task_project_idx" ON "project_task" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_task_assignee_due_idx" ON "project_task" USING btree ("assignee_id","due_date");--> statement-breakpoint
CREATE INDEX "workspace_decision_meeting_idx" ON "workspace_decision" USING btree ("meeting_id");--> statement-breakpoint
CREATE INDEX "workspace_document_team_idx" ON "workspace_document" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "workspace_event_team_start_idx" ON "workspace_event" USING btree ("team_id","starts_at");--> statement-breakpoint
CREATE INDEX "workspace_meeting_team_date_idx" ON "workspace_meeting" USING btree ("team_id","held_at");
--> statement-breakpoint
-- Existing projects have no historical update timestamp; initialize it from creation.
UPDATE "project" SET "updated_at" = "created_at";
