ALTER TYPE "public"."proposal_trigger" ADD VALUE 'rules';--> statement-breakpoint
CREATE TABLE "reading_correction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"universe_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"subject_entity_id" uuid NOT NULL,
	"predicate_id" uuid NOT NULL,
	"object_entity_id" uuid,
	"object_literal" jsonb,
	"sentence_hash" text NOT NULL,
	"flag_proposal_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reading_correction_one_object" CHECK (("reading_correction"."object_entity_id" is null) <> ("reading_correction"."object_literal" is null))
);
--> statement-breakpoint
ALTER TABLE "proposal" DROP CONSTRAINT "proposal_origin_shape";--> statement-breakpoint
ALTER TABLE "proposal" ADD COLUMN "flag_key" text;--> statement-breakpoint
ALTER TABLE "reading_correction" ADD CONSTRAINT "reading_correction_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_correction" ADD CONSTRAINT "reading_correction_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_correction" ADD CONSTRAINT "reading_correction_subject_entity_id_entity_id_fk" FOREIGN KEY ("subject_entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_correction" ADD CONSTRAINT "reading_correction_predicate_id_relation_type_id_fk" FOREIGN KEY ("predicate_id") REFERENCES "public"."relation_type"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_correction" ADD CONSTRAINT "reading_correction_object_entity_id_entity_id_fk" FOREIGN KEY ("object_entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_correction" ADD CONSTRAINT "reading_correction_flag_proposal_id_proposal_id_fk" FOREIGN KEY ("flag_proposal_id") REFERENCES "public"."proposal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_correction" ADD CONSTRAINT "reading_correction_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reading_correction_triple_key" ON "reading_correction" USING btree ("entity_id","subject_entity_id","predicate_id",coalesce("object_entity_id", '00000000-0000-0000-0000-000000000000'::uuid),md5(coalesce("object_literal"::text, '')));--> statement-breakpoint
CREATE INDEX "reading_correction_universe_idx" ON "reading_correction" USING btree ("universe_id","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "proposal_rule_flag_key" ON "proposal" USING btree ("universe_id","flag_key") WHERE "proposal"."flag_key" is not null and "proposal"."outcome" in ('pending', 'rejected');--> statement-breakpoint
ALTER TABLE "proposal" ADD CONSTRAINT "proposal_flag_key_is_flag" CHECK ("proposal"."flag_key" is null or "proposal"."kind" = 'flag');--> statement-breakpoint
ALTER TABLE "proposal" ADD CONSTRAINT "proposal_origin_shape" CHECK ("proposal"."origin" in ('loremaster', 'import', 'session', 'gm', 'rules') or ("proposal"."origin" like 'mcp:%' and char_length("proposal"."origin") between 5 and 104 and "proposal"."origin" !~ '[[:cntrl:]\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]' and substring("proposal"."origin" from 5) = btrim(substring("proposal"."origin" from 5))));--> statement-breakpoint
-- LOR-1306 (B91): the shipped catalogue gains `status`, what an entry is as a value ("alive",
-- "dead", "in ruins"). The rule that flags an entry acting after its end reads it, and the readings
-- (LOR-1299) will write it. It takes a text value, a subject of any shipped kind (and so of any kind
-- a GM added under one), one value at a time, and it holds over time: a claim of it has an interval
-- like any other ("dead from session 4").
INSERT INTO "relation_type" ("universe_id", "key", "label", "inverse_label", "cardinality", "allowed_from", "allowed_to", "object_kind", "value_type", "functional", "temporal")
VALUES (NULL, 'status', 'status', 'status', 'many_to_one', '{character,place,faction,item,event,session}', '{}', 'literal', 'text', true, true);--> statement-breakpoint
-- relation_type's inverse trigger is deferred and the migrator runs every migration in one
-- transaction: the insert above queued an event, and a later migration that altered `relation_type`
-- would fail with "pending trigger events". Run it now.
SET CONSTRAINTS "relation_type_inverse_trigger" IMMEDIATE;
