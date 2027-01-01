CREATE TYPE "public"."recording_consent_how" AS ENUM('own_device', 'said_aloud', 'gm_attests');--> statement-breakpoint
CREATE TYPE "public"."recording_source" AS ENUM('live', 'audio', 'tracks', 'transcript');--> statement-breakpoint
CREATE TYPE "public"."recording_state" AS ENUM('draft', 'awaiting_consent', 'recording', 'paused', 'interrupted', 'finishing', 'waiting_for_device', 'queued', 'transcribing', 'naming_speakers', 'proposing', 'in_review', 'done', 'failed', 'discarded', 'expired', 'deleted');--> statement-breakpoint
CREATE TYPE "public"."recording_withdraw" AS ENUM('remove_lines', 'delete_all');--> statement-breakpoint
ALTER TYPE "public"."model_call_agent" ADD VALUE 'session';--> statement-breakpoint
-- A new `model_purpose` value cannot be used in the transaction that adds it, and the migrator
-- runs every pending migration in one: the type is rebuilt, as for 'import' (0027).
CREATE TYPE "public"."model_purpose_new" AS ENUM ('cheap', 'premium', 'multimodal', 'embedding', 'image', 'rerank', 'import', 'transcription');--> statement-breakpoint
ALTER TABLE "model_config" ALTER COLUMN "purpose" TYPE "public"."model_purpose_new" USING "purpose"::text::"public"."model_purpose_new";--> statement-breakpoint
DROP TYPE "public"."model_purpose";--> statement-breakpoint
ALTER TYPE "public"."model_purpose_new" RENAME TO "model_purpose";--> statement-breakpoint
CREATE TABLE "recording" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"universe_id" uuid NOT NULL,
	"session_entity_id" uuid,
	"created_by" text,
	"source" "recording_source" NOT NULL,
	"state" "recording_state" DEFAULT 'draft' NOT NULL,
	"language" text NOT NULL,
	"consent_code" text NOT NULL,
	"data_key" text,
	"hold_id" uuid,
	"seconds" integer,
	"expected" jsonb,
	"voices" jsonb,
	"reading" jsonb,
	"plan_id" uuid,
	"quotes_kept" boolean,
	"failed_stage" text,
	"failure" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"run_after" timestamp with time zone,
	"lease_holder" uuid,
	"lease_expires_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"stopped_at" timestamp with time zone,
	"last_sign_at" timestamp with time zone DEFAULT now() NOT NULL,
	"state_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"audio_deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recording_language" CHECK ("recording"."language" in ('en', 'it'))
);
--> statement-breakpoint
CREATE TABLE "recording_chunk" (
	"recording_id" uuid NOT NULL,
	"track" integer NOT NULL,
	"segment" integer NOT NULL,
	"seq" integer NOT NULL,
	"sha256" text NOT NULL,
	"bytes" integer NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recording_chunk_recording_id_track_segment_seq_pk" PRIMARY KEY("recording_id","track","segment","seq")
);
--> statement-breakpoint
CREATE TABLE "recording_consent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recording_id" uuid NOT NULL,
	"name" text NOT NULL,
	"how" "recording_consent_how" NOT NULL,
	"agreed" boolean NOT NULL,
	"wording_version" text NOT NULL,
	"language" text NOT NULL,
	"recipients" text NOT NULL,
	"receipt" text,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"withdraw_request" "recording_withdraw",
	"removed_voices" jsonb,
	"settled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "recording_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recording_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"at_ms" integer NOT NULL,
	"end_ms" integer,
	"text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recording_event_kind" CHECK ("recording_event"."kind" in ('mark', 'note', 'pause', 'gap'))
);
--> statement-breakpoint
CREATE TABLE "recording_segment" (
	"recording_id" uuid NOT NULL,
	"track" integer NOT NULL,
	"segment" integer NOT NULL,
	"start_ms" integer NOT NULL,
	CONSTRAINT "recording_segment_recording_id_track_segment_pk" PRIMARY KEY("recording_id","track","segment")
);
--> statement-breakpoint
CREATE TABLE "recording_track" (
	"recording_id" uuid NOT NULL,
	"track" integer NOT NULL,
	"name" text,
	CONSTRAINT "recording_track_recording_id_track_pk" PRIMARY KEY("recording_id","track")
);
--> statement-breakpoint
CREATE TABLE "recording_transcript" (
	"recording_id" uuid PRIMARY KEY NOT NULL,
	"lines" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_session_entity_id_entity_id_fk" FOREIGN KEY ("session_entity_id") REFERENCES "public"."entity"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_plan_id_proposal_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."proposal_plan"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_chunk" ADD CONSTRAINT "recording_chunk_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_consent" ADD CONSTRAINT "recording_consent_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_event" ADD CONSTRAINT "recording_event_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_segment" ADD CONSTRAINT "recording_segment_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_track" ADD CONSTRAINT "recording_track_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_transcript" ADD CONSTRAINT "recording_transcript_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recording_consent_code_key" ON "recording" USING btree ("consent_code");--> statement-breakpoint
CREATE INDEX "recording_universe_idx" ON "recording" USING btree ("universe_id","created_at");--> statement-breakpoint
CREATE INDEX "recording_due_idx" ON "recording" USING btree ("state","run_after") WHERE "recording"."state" in ('queued', 'transcribing', 'naming_speakers', 'proposing');--> statement-breakpoint
CREATE INDEX "recording_consent_recording_idx" ON "recording_consent" USING btree ("recording_id");--> statement-breakpoint
CREATE INDEX "recording_event_recording_idx" ON "recording_event" USING btree ("recording_id","at_ms");--> statement-breakpoint
-- LOR-1321: the model the speech study chose (docs/models.md, "a played evening").
INSERT INTO "model_config" ("purpose", "provider", "model_id", "active", "params")
VALUES ('transcription', 'microsoft', 'microsoft/mai-transcribe-2.5', true, '{"currency": "USD"}');--> statement-breakpoint
-- LOR-1322: priced per started hour of recording. Provisional: waiting for Lorenzo.
INSERT INTO "operation_price" ("operation", "label", "credits", "kind", "notes")
VALUES
	('session.transcribe', 'Writing out a recorded session, per started hour', 30.0000, 'generation',
		'Provisional until Lorenzo decides (LOR-1322). 45 credits per started hour with session.recap.'),
	('session.recap', 'Recap of a recorded session, per started hour', 15.0000, 'generation',
		'Provisional until Lorenzo decides (LOR-1322). 45 credits per started hour with session.transcribe.')
ON CONFLICT ("operation") DO NOTHING;
