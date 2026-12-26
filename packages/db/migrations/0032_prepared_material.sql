CREATE TABLE "warm_job" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"universe_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"night" date,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_holder" text,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "prepare_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "warm_reset_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "warm_job" ADD CONSTRAINT "warm_job_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warm_job" ADD CONSTRAINT "warm_job_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "warm_job_claimed_key" ON "warm_job" USING btree ("universe_id") WHERE "warm_job"."status" = 'claimed';--> statement-breakpoint
CREATE UNIQUE INDEX "warm_job_pending_key" ON "warm_job" USING btree ("universe_id","reason","entity_id") WHERE "warm_job"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "warm_job_night_key" ON "warm_job" USING btree ("universe_id","night");--> statement-breakpoint
CREATE INDEX "warm_job_due_idx" ON "warm_job" USING btree ("status","run_after");