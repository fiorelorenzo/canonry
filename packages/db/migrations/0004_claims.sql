CREATE TYPE "public"."claim_source_kind" AS ENUM('gm', 'proposal', 'import', 'reading', 'session', 'derived');--> statement-breakpoint
CREATE TYPE "public"."claim_status" AS ENUM('active', 'superseded', 'retracted');--> statement-breakpoint
CREATE TABLE "claim" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"universe_id" uuid NOT NULL,
	"subject_entity_id" uuid NOT NULL,
	"predicate_id" uuid NOT NULL,
	"object_entity_id" uuid,
	"object_literal" jsonb,
	"source_kind" "claim_source_kind" NOT NULL,
	"status" "claim_status" DEFAULT 'active' NOT NULL,
	"source_revision_id" uuid,
	"span_start" integer,
	"span_end" integer,
	"proposal_id" uuid,
	"author_kind" "author_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claim_one_object" CHECK (("claim"."object_entity_id" is null) <> ("claim"."object_literal" is null)),
	CONSTRAINT "claim_subject_ne_object" CHECK ("claim"."object_entity_id" is null or "claim"."subject_entity_id" <> "claim"."object_entity_id"),
	CONSTRAINT "claim_literal_shape" CHECK ("claim"."object_literal" is null or jsonb_typeof("claim"."object_literal" -> 'value') in ('string', 'number', 'boolean')),
	CONSTRAINT "claim_span_valid" CHECK (("claim"."source_revision_id" is null) = ("claim"."span_start" is null) and ("claim"."span_start" is null) = ("claim"."span_end" is null) and ("claim"."span_start" is null or "claim"."span_end" > "claim"."span_start")),
	CONSTRAINT "claim_reading_has_span" CHECK ("claim"."source_kind" <> 'reading' or "claim"."source_revision_id" is not null),
	CONSTRAINT "claim_proposal_is_ai_accepted" CHECK ("claim"."source_kind" not in ('proposal', 'import') or "claim"."author_kind" = 'ai_accepted'),
	CONSTRAINT "claim_gm_is_human" CHECK ("claim"."source_kind" <> 'gm' or "claim"."author_kind" = 'human')
);--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_subject_entity_id_entity_id_fk" FOREIGN KEY ("subject_entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_predicate_id_relation_type_id_fk" FOREIGN KEY ("predicate_id") REFERENCES "public"."relation_type"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_object_entity_id_entity_id_fk" FOREIGN KEY ("object_entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_source_revision_id_revision_id_fk" FOREIGN KEY ("source_revision_id") REFERENCES "public"."revision"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_proposal_id_proposal_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "claim_entity_active_key" ON "claim" USING btree ("predicate_id","subject_entity_id","object_entity_id","source_kind") WHERE "claim"."status" = 'active' and "claim"."object_entity_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "claim_literal_active_key" ON "claim" USING btree ("predicate_id","subject_entity_id",md5("object_literal"::text),"source_kind",coalesce("source_revision_id", '00000000-0000-0000-0000-000000000000'::uuid),coalesce("span_start", -1)) WHERE "claim"."status" = 'active' and "claim"."object_literal" is not null;--> statement-breakpoint
CREATE INDEX "claim_subject_idx" ON "claim" USING btree ("subject_entity_id","status");--> statement-breakpoint
CREATE INDEX "claim_object_entity_idx" ON "claim" USING btree ("object_entity_id") WHERE "claim"."object_entity_id" is not null;--> statement-breakpoint
CREATE INDEX "claim_universe_predicate_idx" ON "claim" USING btree ("universe_id","predicate_id");--> statement-breakpoint
CREATE INDEX "claim_source_revision_idx" ON "claim" USING btree ("source_revision_id") WHERE "claim"."source_revision_id" is not null;--> statement-breakpoint
CREATE INDEX "claim_proposal_idx" ON "claim" USING btree ("proposal_id") WHERE "claim"."proposal_id" is not null;--> statement-breakpoint
-- A claim must satisfy its predicate, and the database is where that is held for every writer
-- (`validateClaim` in schema/claim-rules.ts is the same rules as codes a form or a tool can
-- explain). It runs on a claim's insert and on any update of what it says, and on nothing else,
-- so a row that predates a later change to a predicate (a kind that moved) can still be
-- retracted. The rows this migration copies in are copied before the trigger exists: they were
-- written under the old rules and mean what they meant.
CREATE FUNCTION public.claim_check() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
	pred relation_type%ROWTYPE;
	subject_kind uuid;
	subject_universe uuid;
	object_kind uuid;
	object_universe uuid;
	expected_json text;
BEGIN
	SELECT * INTO pred FROM relation_type WHERE id = NEW.predicate_id;
	IF pred.universe_id IS NOT NULL AND pred.universe_id <> NEW.universe_id THEN
		RAISE EXCEPTION 'claim: predicate % is another universe''s own', NEW.predicate_id
			USING ERRCODE = 'check_violation', CONSTRAINT = 'claim_predicate_scope';
	END IF;
	IF (pred.object_kind = 'entity') <> (NEW.object_entity_id IS NOT NULL) THEN
		RAISE EXCEPTION 'claim: predicate % takes an object of kind %', pred.id, pred.object_kind
			USING ERRCODE = 'check_violation', CONSTRAINT = 'claim_object_matches_predicate';
	END IF;
	SELECT kind_id, universe_id INTO subject_kind, subject_universe FROM entity WHERE id = NEW.subject_entity_id;
	IF subject_universe IS DISTINCT FROM NEW.universe_id THEN
		RAISE EXCEPTION 'claim: subject % is not in universe %', NEW.subject_entity_id, NEW.universe_id
			USING ERRCODE = 'check_violation', CONSTRAINT = 'claim_entities_in_universe';
	END IF;
	IF NOT EXISTS (SELECT 1 FROM unnest(pred.allowed_from) AS d(key) WHERE entity_kind_is_under(subject_kind, d.key)) THEN
		RAISE EXCEPTION 'claim: the subject % is not of a kind predicate % has in its domain', NEW.subject_entity_id, pred.id
			USING ERRCODE = 'check_violation', CONSTRAINT = 'claim_subject_in_domain';
	END IF;
	IF NEW.object_entity_id IS NOT NULL THEN
		SELECT kind_id, universe_id INTO object_kind, object_universe FROM entity WHERE id = NEW.object_entity_id;
		IF object_universe IS DISTINCT FROM NEW.universe_id THEN
			RAISE EXCEPTION 'claim: object % is not in universe %', NEW.object_entity_id, NEW.universe_id
				USING ERRCODE = 'check_violation', CONSTRAINT = 'claim_entities_in_universe';
		END IF;
		IF NOT EXISTS (SELECT 1 FROM unnest(pred.allowed_to) AS r(key) WHERE entity_kind_is_under(object_kind, r.key)) THEN
			RAISE EXCEPTION 'claim: the object % is not of a kind predicate % has in its range', NEW.object_entity_id, pred.id
				USING ERRCODE = 'check_violation', CONSTRAINT = 'claim_object_in_range';
		END IF;
	ELSIF NEW.object_literal IS NOT NULL THEN
		-- (computed apart: plpgsql ends an IF condition at the first THEN, a CASE's included)
		expected_json := CASE pred.value_type
			WHEN 'text' THEN 'string' WHEN 'number' THEN 'number' WHEN 'boolean' THEN 'boolean' END;
		IF jsonb_typeof(NEW.object_literal -> 'value') IS DISTINCT FROM expected_json THEN
			RAISE EXCEPTION 'claim: predicate % holds a % value', pred.id, pred.value_type
				USING ERRCODE = 'check_violation', CONSTRAINT = 'claim_value_type';
		END IF;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
-- The shipped catalogue gains the one predicate `fact` needs to move into claims: a statement,
-- a sentence of an entry's own text. A fact had no predicate, and a claim has to have one. It
-- takes a text value, a subject of any shipped kind (so any kind a GM added under one) and many
-- values per subject. No other attribute predicate ships: which ones the readings need is
-- decided by the card that writes readings.
INSERT INTO "relation_type" ("universe_id", "key", "label", "inverse_label", "cardinality", "allowed_from", "allowed_to", "object_kind", "value_type")
VALUES (NULL, 'statement', 'statement', 'statement', 'many_to_many', '{character,place,faction,item,event,session}', '{}', 'literal', 'text');--> statement-breakpoint
-- relation_type's inverse trigger is deferred, and the migrator runs every migration in one
-- transaction: the insert above queued an event, and a later migration that altered
-- `relation_type` would fail with "pending trigger events". Run it now.
SET CONSTRAINTS "relation_type_inverse_trigger" IMMEDIATE;--> statement-breakpoint
-- Every relation becomes the claim with its id: the same two entries, the same predicate, the same
-- author and the same dates. A GM's own is `gm`. An AI's is the accepted proposal that wrote it
-- (matched on the type and the two ends, the newest accept when there are several), `import` when
-- that proposal came from an import job and `proposal` otherwise or when none is found.
INSERT INTO "claim" ("id", "universe_id", "subject_entity_id", "predicate_id", "object_entity_id", "source_kind", "status", "proposal_id", "author_kind", "created_at", "updated_at")
SELECT r.id, r.universe_id, r.from_entity_id, r.relation_type_id, r.to_entity_id,
	CASE WHEN r.author_kind = 'human' THEN 'gm' WHEN p.trigger = 'import' THEN 'import' ELSE 'proposal' END::claim_source_kind,
	'active', p.id, r.author_kind, r.created_at, r.updated_at
FROM relation r
LEFT JOIN LATERAL (
	SELECT pr.id, pr.trigger FROM proposal pr
	WHERE pr.kind = 'relation' AND pr.outcome = 'accepted'
		AND pr.relation_type_id = r.relation_type_id
		AND pr.target_entity_id = r.from_entity_id
		AND pr.related_entity_id = r.to_entity_id
	ORDER BY pr.decided_at DESC NULLS LAST, pr.created_at DESC
	LIMIT 1
) p ON r.author_kind = 'ai_accepted';--> statement-breakpoint
-- Every fact becomes a `statement` claim with its id, its entity as the subject, its sentence as
-- the value (tagged with the entry's language when it has one) and the span it already had, read
-- from its source revision: that is what a reading is. Two facts that say the same thing from the
-- same span of the same revision would be one claim, so the first of them is kept, and the
-- revelations of the others are pointed at it below (`fact` had no such uniqueness, and a database
-- that has any of those must not fail its migration on it).
CREATE TABLE "_fact_keeper" AS
SELECT f.id AS fact_id,
	first_value(f.id) OVER (PARTITION BY f.entity_id, f.statement, f.source_revision_id, f.span_start ORDER BY f.created_at, f.id) AS keeper_id
FROM fact f;--> statement-breakpoint
INSERT INTO "claim" ("id", "universe_id", "subject_entity_id", "predicate_id", "object_literal", "source_kind", "status", "source_revision_id", "span_start", "span_end", "author_kind", "created_at", "updated_at")
SELECT f.id, f.universe_id, f.entity_id,
	(SELECT id FROM relation_type WHERE universe_id IS NULL AND key = 'statement'),
	CASE WHEN e.language IS NULL THEN jsonb_build_object('value', f.statement)
		ELSE jsonb_build_object('value', f.statement, 'lang', e.language) END,
	'reading', 'active', f.source_revision_id, f.span_start, f.span_end, f.author_kind, f.created_at, f.created_at
FROM fact f
JOIN _fact_keeper k ON k.fact_id = f.id AND k.keeper_id = f.id
JOIN entity e ON e.id = f.entity_id;--> statement-breakpoint
-- Revelations keep pointing at the same thing: the id they held is the claim's id.
ALTER TABLE "revelation" ADD COLUMN "claim_id" uuid;--> statement-breakpoint
UPDATE "revelation" rv SET "claim_id" = CASE rv.kind
	WHEN 'relation' THEN rv.relation_id
	ELSE (SELECT k.keeper_id FROM _fact_keeper k WHERE k.fact_id = rv.fact_id) END
WHERE rv.kind IN ('fact', 'relation');--> statement-breakpoint
-- A revelation of a duplicate fact, now pointing at the keeper, can meet the keeper's own in the
-- same session. One is enough (revealing the same thing twice in a session is a no-op); the one
-- that was confirmed first stays.
DELETE FROM "revelation" rv USING (
	SELECT id, row_number() OVER (PARTITION BY claim_id, session_entity_id ORDER BY (confirmed_at IS NULL), confirmed_at, created_at, id) AS rn
	FROM "revelation" WHERE claim_id IS NOT NULL AND session_entity_id IS NOT NULL
) d WHERE rv.id = d.id AND d.rn > 1;--> statement-breakpoint
-- Nothing may be lost on the way: every relation is a claim, every distinct fact is a claim, and
-- every revelation of one has a claim to point at. A database where that is not so stops here, in
-- the same transaction, with everything it had.
DO $$
BEGIN
	IF (SELECT count(*) FROM claim WHERE object_entity_id IS NOT NULL) <> (SELECT count(*) FROM relation) THEN
		RAISE EXCEPTION 'claims migration: a relation was not carried over';
	END IF;
	IF (SELECT count(*) FROM claim WHERE object_literal IS NOT NULL) <> (SELECT count(DISTINCT keeper_id) FROM _fact_keeper) THEN
		RAISE EXCEPTION 'claims migration: a fact was not carried over';
	END IF;
	IF EXISTS (SELECT 1 FROM revelation WHERE kind IN ('fact', 'relation') AND claim_id IS NULL) THEN
		RAISE EXCEPTION 'claims migration: a revelation lost the thing it revealed';
	END IF;
END
$$;--> statement-breakpoint
-- `revelation.kind` collapses `fact` and `relation` into `claim`. A value cannot be dropped from
-- an enum, so the type is replaced.
ALTER TABLE "revelation" ALTER COLUMN "kind" SET DATA TYPE text USING "kind"::text;--> statement-breakpoint
UPDATE "revelation" SET "kind" = 'claim' WHERE "kind" IN ('fact', 'relation');--> statement-breakpoint
DROP TYPE "public"."revelation_kind";--> statement-breakpoint
CREATE TYPE "public"."revelation_kind" AS ENUM('entity', 'claim');--> statement-breakpoint
ALTER TABLE "revelation" ALTER COLUMN "kind" SET DATA TYPE "revelation_kind" USING "kind"::"revelation_kind";--> statement-breakpoint
DROP INDEX "revelation_fact_session_key";--> statement-breakpoint
DROP INDEX "revelation_relation_session_key";--> statement-breakpoint
ALTER TABLE "revelation" DROP CONSTRAINT "revelation_fact_id_fact_id_fk";--> statement-breakpoint
ALTER TABLE "revelation" DROP CONSTRAINT "revelation_relation_id_relation_id_fk";--> statement-breakpoint
ALTER TABLE "revelation" DROP COLUMN "fact_id";--> statement-breakpoint
ALTER TABLE "revelation" DROP COLUMN "relation_id";--> statement-breakpoint
ALTER TABLE "revelation" ADD CONSTRAINT "revelation_claim_id_claim_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claim"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "revelation_claim_session_key" ON "revelation" USING btree ("claim_id","session_entity_id");--> statement-breakpoint
ALTER TABLE "revelation" ADD CONSTRAINT "revelation_entity_kind" CHECK (("revelation"."kind" = 'entity') = ("revelation"."entity_id" is not null));--> statement-breakpoint
ALTER TABLE "revelation" ADD CONSTRAINT "revelation_claim_kind" CHECK (("revelation"."kind" = 'claim') = ("revelation"."claim_id" is not null));--> statement-breakpoint
-- relation_type's object kind could not change under a relation; it cannot under a claim either.
-- Replaced before `relation` goes, so nothing names a table that is no longer there.
CREATE OR REPLACE FUNCTION public.relation_type_object_kind_frozen() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF NEW.object_kind <> OLD.object_kind AND EXISTS (
		SELECT 1 FROM claim WHERE predicate_id = NEW.id
	) THEN
		RAISE EXCEPTION 'relation_type: % has claims and cannot change what its object is', NEW.id
			USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_object_kind_frozen';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TABLE "relation" CASCADE;--> statement-breakpoint
DROP TABLE "fact" CASCADE;--> statement-breakpoint
DROP TABLE "_fact_keeper";--> statement-breakpoint
DROP FUNCTION public.relation_type_object_entity();--> statement-breakpoint
CREATE TRIGGER claim_check_trigger BEFORE INSERT OR UPDATE OF universe_id, subject_entity_id, predicate_id, object_entity_id, object_literal ON public.claim FOR EACH ROW EXECUTE FUNCTION public.claim_check();
