CREATE TABLE "consent_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"family_id" integer NOT NULL,
	"version" text NOT NULL,
	"method" text NOT NULL,
	"agreed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consent_notices" (
	"version" text PRIMARY KEY NOT NULL,
	"wording" jsonb NOT NULL,
	"first_shown_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "consent_log" ADD CONSTRAINT "consent_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consent_log_user_idx" ON "consent_log" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "consent_log_family_idx" ON "consent_log" USING btree ("family_id");--> statement-breakpoint
INSERT INTO "consent_log" ("user_id", "family_id", "version", "method", "agreed_at")
	SELECT "id", COALESCE("parent_id", "id"), "consent_version", 'before_log', "consent_at"
	FROM "users" WHERE "role" = 'parent' AND "consent_at" IS NOT NULL AND "consent_version" IS NOT NULL;
