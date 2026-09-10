CREATE TYPE "public"."access_request_status" AS ENUM('pending', 'approved', 'denied');--> statement-breakpoint
CREATE TABLE "access_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"address" text NOT NULL,
	"display_name" text NOT NULL,
	"contact" text NOT NULL,
	"message" text NOT NULL,
	"status" "access_request_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	CONSTRAINT "access_request_address_unique" UNIQUE("address"),
	CONSTRAINT "access_request_address_lowercase_hex_check" CHECK ("access_request"."address" ~ '^0x[0-9a-f]{40}$')
);
--> statement-breakpoint
CREATE TABLE "auth_nonce" (
	"nonce" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"issued_to_ip" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit_window" (
	"route" text NOT NULL,
	"subject" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "rate_limit_window_route_subject_pk" PRIMARY KEY("route","subject"),
	CONSTRAINT "rate_limit_window_count_positive_check" CHECK ("rate_limit_window"."count" > 0)
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"wallet_identity_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_agent" text,
	CONSTRAINT "session_id_256_bit_hex_check" CHECK ("session"."id" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "access_request" ADD CONSTRAINT "access_request_decided_by_member_person_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_member_id_member_person_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_wallet_identity_id_wallet_identity_id_fk" FOREIGN KEY ("wallet_identity_id") REFERENCES "public"."wallet_identity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_nonce_expires_at_idx" ON "auth_nonce" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_nonce_unconsumed_idx" ON "auth_nonce" USING btree ("nonce") WHERE "auth_nonce"."consumed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "rate_limit_window_expires_at_idx" ON "rate_limit_window" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "rate_limit_window_window_start_idx" ON "rate_limit_window" USING btree ("window_start");--> statement-breakpoint
CREATE INDEX "session_expires_at_idx" ON "session" USING btree ("expires_at");