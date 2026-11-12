ALTER TYPE "public"."task_status" ADD VALUE 'blocked' BEFORE 'done';--> statement-breakpoint
ALTER TABLE "project_task" ALTER COLUMN "project_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN "team_id" uuid;--> statement-breakpoint
-- Retain task IDs and infer ownership only from the actual owning project.
-- NOT NULL deliberately fails if legacy tasks have no real project team; no team is fabricated.
UPDATE "team" SET "updated_at" = "created_at";--> statement-breakpoint
UPDATE "project_task" AS t SET "team_id" = p."team_id" FROM "project" AS p WHERE p."id" = t."project_id";--> statement-breakpoint
ALTER TABLE "project_task" ALTER COLUMN "team_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_id_team_unique" UNIQUE("id","team_id");--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "task_project_team_fk" FOREIGN KEY ("project_id","team_id") REFERENCES "public"."project"("id","team_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_team_status_idx" ON "project_task" USING btree ("team_id","status");--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "task_title_nonempty" CHECK (length(trim("project_task"."title")) > 0);