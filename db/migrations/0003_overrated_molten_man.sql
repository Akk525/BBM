CREATE TYPE "public"."opportunity_kind" AS ENUM('sponsorship', 'collaboration', 'workshop', 'grant', 'technical_partnership', 'event');--> statement-breakpoint
CREATE TYPE "public"."opportunity_stage" AS ENUM('prospect', 'contacted', 'meeting', 'pitching', 'negotiating', 'active', 'dormant', 'closed');--> statement-breakpoint
CREATE TABLE "external_contact" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"email" text,
	"title" text,
	"notes" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opportunity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" "opportunity_kind" NOT NULL,
	"stage" "opportunity_stage" DEFAULT 'prospect' NOT NULL,
	"owner_id" uuid,
	"next_follow_up" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"website" text,
	"relationship_owner_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "external_contact" ADD CONSTRAINT "external_contact_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_contact" ADD CONSTRAINT "external_contact_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_owner_id_member_person_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_relationship_owner_id_member_person_id_fk" FOREIGN KEY ("relationship_owner_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "external_contact_organization_id_idx" ON "external_contact" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "opportunity_organization_id_idx" ON "opportunity" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "opportunity_next_follow_up_idx" ON "opportunity" USING btree ("next_follow_up");