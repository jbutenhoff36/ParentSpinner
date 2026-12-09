CREATE TABLE "family_goals" (
	"id" serial PRIMARY KEY NOT NULL,
	"family_id" integer NOT NULL,
	"days" integer NOT NULL,
	"prize" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"streak_start" timestamp DEFAULT now() NOT NULL,
	"resets" integer DEFAULT 0 NOT NULL,
	"best_days" integer DEFAULT 0 NOT NULL,
	"last_reset_at" timestamp,
	"last_reset_child_id" integer,
	"created_by" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"won_at" timestamp,
	"ended_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "family_goals" ADD CONSTRAINT "family_goals_family_id_users_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_goals" ADD CONSTRAINT "family_goals_last_reset_child_id_child_profiles_id_fk" FOREIGN KEY ("last_reset_child_id") REFERENCES "public"."child_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_goals" ADD CONSTRAINT "family_goals_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "family_goals_family_idx" ON "family_goals" USING btree ("family_id");