CREATE TABLE "entry_reading" (
	"entity_id" uuid PRIMARY KEY NOT NULL,
	"universe_id" uuid NOT NULL,
	"sentences" jsonb NOT NULL,
	"unresolved" jsonb NOT NULL,
	"version" integer NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "claim_entity_active_key";--> statement-breakpoint
ALTER TABLE "canon_save_job" ADD COLUMN "reading_outcome" jsonb;--> statement-breakpoint
ALTER TABLE "entry_reading" ADD CONSTRAINT "entry_reading_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_reading" ADD CONSTRAINT "entry_reading_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "claim_entity_active_key" ON "claim" USING btree ("predicate_id","subject_entity_id","object_entity_id","source_kind",coalesce(case when "source_kind" = 'reading' then "source_revision_id" end, '00000000-0000-0000-0000-000000000000'::uuid),coalesce(case when "source_kind" = 'reading' then "span_start" end, -1),coalesce("valid_from", 0),coalesce("valid_to", 2147483647)) WHERE "claim"."status" = 'active' and "claim"."object_entity_id" is not null;--> statement-breakpoint
-- The reading pass (LOR-1299) is recorded like every model call and charged nothing: a save
-- must not cost credits for the GM's own text to be read.
INSERT INTO "operation_price" ("operation", "label", "credits", "kind", "notes", "updated_by")
VALUES ('reading.extract', 'Reading a saved entry', '0.0000', 'reading', 'Reading is free: it writes no prose, only the graph behind the GM''s own sentences.', NULL);
