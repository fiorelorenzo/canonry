CREATE TYPE "public"."sound_job_status" AS ENUM('pending', 'claimed', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "sound_job" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" "sound_job_status" DEFAULT 'pending' NOT NULL,
	"prompt" text NOT NULL,
	"seconds" integer NOT NULL,
	"seed" integer NOT NULL,
	"lease_holder" text,
	"lease_expires_at" timestamp with time zone,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"error" text,
	"audio" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sound_job_seconds_bounded" CHECK ("sound_job"."seconds" between 1 and 70),
	CONSTRAINT "sound_job_prompt_bounded" CHECK (length("sound_job"."prompt") <= 400)
);
--> statement-breakpoint
CREATE INDEX "sound_job_claim_idx" ON "sound_job" USING btree ("status","created_at");--> statement-breakpoint
-- LOR-2292: the listening check of a generated sound is ours to pay, and the prices proposed for
-- sounds made on our own server. No operation charges the three proposals yet: a sound made
-- there is charged as `audio.layer` until they are confirmed.
INSERT INTO "operation_price" ("operation", "label", "credits", "kind", "notes") VALUES
	('audio.listen', 'Check of a generated sound for speech', 0, 'reading', 'Free: the product listens to what it made before anyone hears it.'),
	('audio.oneshot', 'Sound effect, made on our server (proposal)', 1, 'generation', 'Proposed, not charged yet.'),
	('audio.bed', 'Ambient sound of a minute, made on our server (proposal)', 3, 'generation', 'Proposed, not charged yet.'),
	('audio.music', 'Music in three layers, made on our server (proposal)', 8, 'generation', 'Proposed, not charged yet.')
ON CONFLICT ("operation") DO NOTHING;
