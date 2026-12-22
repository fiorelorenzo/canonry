CREATE TABLE "byo_key_refusal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "byo_key" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "byo_key" ADD COLUMN "failed_status" integer;--> statement-breakpoint
ALTER TABLE "byo_key" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "byo_key" ADD COLUMN "retry_after" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "byo_key" ADD COLUMN "checking_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "byo_key_refusal" ADD CONSTRAINT "byo_key_refusal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "byo_key_refusal_user_idx" ON "byo_key_refusal" USING btree ("user_id","created_at");