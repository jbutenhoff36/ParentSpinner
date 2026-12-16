ALTER TABLE "users" ADD COLUMN "consent_at" timestamp;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "consent_version" text;
