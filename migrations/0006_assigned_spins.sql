CREATE TABLE "assigned_spins" (
	"id" serial PRIMARY KEY NOT NULL,
	"child_id" integer NOT NULL,
	"type" text NOT NULL,
	"reason" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"assigned_by" integer,
	"spin_id" varchar(32),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"done_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_prefs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "assigned_spins" ADD CONSTRAINT "assigned_spins_child_id_child_profiles_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."child_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assigned_spins" ADD CONSTRAINT "assigned_spins_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assigned_spins_child_idx" ON "assigned_spins" USING btree ("child_id");