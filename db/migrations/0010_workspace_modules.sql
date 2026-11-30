CREATE TYPE "public"."project_organization_type" AS ENUM('partner', 'sponsor', 'host');--> statement-breakpoint
CREATE TABLE "project_opportunity" (
	"project_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_opportunity_project_id_opportunity_id_pk" PRIMARY KEY("project_id","opportunity_id")
);
--> statement-breakpoint
CREATE TABLE "project_organization" (
	"project_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"relationship_type" "project_organization_type" NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_organization_project_id_organization_id_relationship_type_pk" PRIMARY KEY("project_id","organization_id","relationship_type")
);
--> statement-breakpoint
ALTER TABLE "project_opportunity" ADD CONSTRAINT "project_opportunity_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_opportunity" ADD CONSTRAINT "project_opportunity_opportunity_id_opportunity_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_opportunity" ADD CONSTRAINT "project_opportunity_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_organization" ADD CONSTRAINT "project_organization_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_organization" ADD CONSTRAINT "project_organization_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_organization" ADD CONSTRAINT "project_organization_created_by_member_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_organization" ADD CONSTRAINT "project_organization_updated_by_member_person_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_opportunity_reverse_idx" ON "project_opportunity" USING btree ("opportunity_id","project_id");--> statement-breakpoint
CREATE INDEX "project_organization_reverse_idx" ON "project_organization" USING btree ("organization_id","project_id");