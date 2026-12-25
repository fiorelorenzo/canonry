CREATE TABLE "credit_hold" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"operation" text NOT NULL,
	"credits" numeric(12, 4) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_billing" ALTER COLUMN "import_jobs_quota" SET DEFAULT 100;--> statement-breakpoint
ALTER TABLE "user_billing" ALTER COLUMN "import_documents_quota" SET DEFAULT 20000;--> statement-breakpoint
ALTER TABLE "credit_hold" ADD CONSTRAINT "credit_hold_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_hold_user_idx" ON "credit_hold" USING btree ("user_id");--> statement-breakpoint
-- LOR-1972: every account had no import cap at all. An account an operator already capped
-- keeps its own number.
UPDATE "user_billing" SET "import_jobs_quota" = 100 WHERE "import_jobs_quota" IS NULL;--> statement-breakpoint
UPDATE "user_billing" SET "import_documents_quota" = 20000 WHERE "import_documents_quota" IS NULL;
