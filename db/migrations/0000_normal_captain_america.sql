CREATE TYPE "public"."org_permission" AS ENUM('administrator', 'leadership', 'member');--> statement-breakpoint
CREATE TYPE "public"."person_kind" AS ENUM('member', 'external_contact');--> statement-breakpoint
CREATE TABLE "member" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"org_permission" "org_permission" NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "person" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "person_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_identity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"address" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_identity_address_unique" UNIQUE("address"),
	CONSTRAINT "wallet_identity_address_lowercase_hex_check" CHECK ("wallet_identity"."address" ~ '^0x[0-9a-f]{40}$')
);
--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_identity" ADD CONSTRAINT "wallet_identity_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;