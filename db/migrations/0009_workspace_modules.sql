CREATE TABLE "project_team" (
	"project_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "project_team_project_id_team_id_pk" PRIMARY KEY("project_id","team_id")
);
--> statement-breakpoint
ALTER TABLE "project_team" ADD CONSTRAINT "project_team_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_team" ADD CONSTRAINT "project_team_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_team" ADD CONSTRAINT "project_team_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_team_team_idx" ON "project_team" USING btree ("team_id","project_id");--> statement-breakpoint
-- Backfill observed participation. Do not change project/task IDs or timestamps;
-- historical attribution is unknown, so created_by stays NULL.
INSERT INTO "project_team" ("project_id", "team_id")
SELECT "id", "team_id" FROM "project" WHERE "team_id" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Keep older project INSERT/lead UPDATE writers compatible before enforcing the reverse FK.
CREATE FUNCTION "public"."sync_project_lead_participation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.team_id IS NOT NULL THEN
    INSERT INTO "public"."project_team" (project_id, team_id) VALUES (NEW.id, NEW.team_id)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER project_lead_participation_sync AFTER INSERT OR UPDATE OF team_id ON "project"
FOR EACH ROW EXECUTE FUNCTION "public"."sync_project_lead_participation"();
--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_lead_participation_fk" FOREIGN KEY ("id","team_id") REFERENCES "public"."project_team"("project_id","team_id") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "task_project_participation_fk" FOREIGN KEY ("project_id","team_id") REFERENCES "public"."project_team"("project_id","team_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Validate the broader participation FK before removing the old same-lead constraint.
ALTER TABLE "project_task" DROP CONSTRAINT "task_project_team_fk";
