ALTER TABLE "import_job" ADD COLUMN "locale" text;--> statement-breakpoint
ALTER TABLE "import_job" ADD COLUMN "run_by" text;--> statement-breakpoint
ALTER TABLE "import_job" ADD COLUMN "reading" text;--> statement-breakpoint
ALTER TABLE "import_job" ADD COLUMN "lease_holder" text;--> statement-breakpoint
ALTER TABLE "import_job" ADD COLUMN "lease_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "import_job" ADD COLUMN "restarts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "import_job" ADD CONSTRAINT "import_job_run_by_user_id_fk" FOREIGN KEY ("run_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;