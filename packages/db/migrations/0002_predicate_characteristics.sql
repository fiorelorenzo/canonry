CREATE TYPE "public"."predicate_object_kind" AS ENUM('entity', 'literal');--> statement-breakpoint
CREATE TYPE "public"."predicate_value_type" AS ENUM('text', 'number', 'boolean');--> statement-breakpoint
ALTER TYPE "public"."proposal_trigger" ADD VALUE 'manual';--> statement-breakpoint
ALTER TABLE "relation_type" ADD COLUMN "inverse_of" uuid;--> statement-breakpoint
ALTER TABLE "relation_type" ADD COLUMN "symmetric" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "relation_type" ADD COLUMN "transitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "relation_type" ADD COLUMN "functional" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "relation_type" ADD COLUMN "temporal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "relation_type" ADD COLUMN "object_kind" "predicate_object_kind" DEFAULT 'entity' NOT NULL;--> statement-breakpoint
ALTER TABLE "relation_type" ADD COLUMN "value_type" "predicate_value_type";--> statement-breakpoint
ALTER TABLE "relation_type" ADD CONSTRAINT "relation_type_inverse_of_relation_type_id_fk" FOREIGN KEY ("inverse_of") REFERENCES "public"."relation_type"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relation_type" ADD CONSTRAINT "relation_type_symmetric_is_own_inverse" CHECK ("relation_type"."symmetric" = ("relation_type"."inverse_of" is not distinct from "relation_type"."id"));--> statement-breakpoint
ALTER TABLE "relation_type" ADD CONSTRAINT "relation_type_symmetric_cardinality" CHECK (not "relation_type"."symmetric" or "relation_type"."cardinality" in ('one_to_one', 'many_to_many'));--> statement-breakpoint
ALTER TABLE "relation_type" ADD CONSTRAINT "relation_type_symmetric_ends" CHECK (not "relation_type"."symmetric" or ("relation_type"."allowed_from" <@ "relation_type"."allowed_to" and "relation_type"."allowed_to" <@ "relation_type"."allowed_from"));--> statement-breakpoint
ALTER TABLE "relation_type" ADD CONSTRAINT "relation_type_functional_cardinality" CHECK (not "relation_type"."functional" or "relation_type"."cardinality" in ('one_to_one', 'many_to_one'));--> statement-breakpoint
ALTER TABLE "relation_type" ADD CONSTRAINT "relation_type_literal_has_no_entity_characteristics" CHECK ("relation_type"."object_kind" = 'entity' or not ("relation_type"."symmetric" or "relation_type"."transitive" or "relation_type"."inverse_of" is not null));--> statement-breakpoint
ALTER TABLE "relation_type" ADD CONSTRAINT "relation_type_literal_value_type" CHECK (("relation_type"."object_kind" = 'literal') = ("relation_type"."value_type" is not null));--> statement-breakpoint
ALTER TABLE "relation_type" ADD CONSTRAINT "relation_type_literal_no_range" CHECK ("relation_type"."object_kind" = 'entity' or (cardinality("relation_type"."allowed_to") = 0 and "relation_type"."cardinality" in ('many_to_one', 'many_to_many')));--> statement-breakpoint
CREATE FUNCTION public.relation_type_symmetric_inverse() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	-- A symmetric predicate is its own inverse, and the row's own id is only known here, so a
	-- writer that says `symmetric` and nothing else gets the rest filled in. The CHECK
	-- `relation_type_symmetric_is_own_inverse` is what refuses the contradictory cases.
	IF NEW.symmetric AND NEW.inverse_of IS NULL THEN
		NEW.inverse_of := NEW.id;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.relation_type_inverse_check() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
	me relation_type%ROWTYPE;
	partner relation_type%ROWTYPE;
	mirrored relation_cardinality;
BEGIN
	-- Read the row as it is when the transaction ends, not as this event saw it: a pair is
	-- written as two rows and this runs deferred, so it only judges the finished state.
	SELECT * INTO me FROM relation_type WHERE id = NEW.id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	IF me.inverse_of IS NOT NULL THEN
		SELECT * INTO partner FROM relation_type WHERE id = me.inverse_of;
		IF partner.universe_id IS DISTINCT FROM me.universe_id THEN
			RAISE EXCEPTION 'relation_type: the inverse of % is not in its scope', me.id
				USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_inverse_scope';
		END IF;
		IF partner.inverse_of IS DISTINCT FROM me.id THEN
			RAISE EXCEPTION 'relation_type: % names % as its inverse and is not named back', me.id, partner.id
				USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_inverse_mutual';
		END IF;
		-- A valid inverse swaps domain and range and reverses the cardinality ("guards" from
		-- characters to places, one to many, is "guarded by" from places to characters, many to
		-- one). A predicate that is its own inverse is `symmetric`, which has its own CHECKs.
		IF partner.id <> me.id THEN
			IF NOT (me.allowed_from <@ partner.allowed_to AND partner.allowed_to <@ me.allowed_from
				AND me.allowed_to <@ partner.allowed_from AND partner.allowed_from <@ me.allowed_to) THEN
				RAISE EXCEPTION 'relation_type: % and % do not swap domain and range', me.id, partner.id
					USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_inverse_ends';
			END IF;
			-- (computed apart: plpgsql ends an IF condition at the first THEN, a CASE's included)
			mirrored := CASE me.cardinality
				WHEN 'one_to_many' THEN 'many_to_one'::relation_cardinality
				WHEN 'many_to_one' THEN 'one_to_many'::relation_cardinality
				ELSE me.cardinality
			END;
			IF partner.cardinality <> mirrored THEN
				RAISE EXCEPTION 'relation_type: % and % do not reverse cardinality', me.id, partner.id
					USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_inverse_cardinality';
			END IF;
		END IF;
	END IF;
	-- A row that stopped pointing at its old partner must not leave the partner pointing here.
	IF TG_OP = 'UPDATE' AND OLD.inverse_of IS NOT NULL AND OLD.inverse_of <> me.id
		AND OLD.inverse_of IS DISTINCT FROM me.inverse_of THEN
		SELECT * INTO partner FROM relation_type WHERE id = OLD.inverse_of;
		IF FOUND AND partner.inverse_of = me.id THEN
			RAISE EXCEPTION 'relation_type: % still names % as its inverse', partner.id, me.id
				USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_inverse_mutual';
		END IF;
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.relation_type_kinds_check() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
	kind_key text;
BEGIN
	-- Domain and range are kind keys, and a key only means something if the predicate's
	-- universe can see a kind of that name: a shipped one, or one of its own.
	FOREACH kind_key IN ARRAY (NEW.allowed_from || NEW.allowed_to) LOOP
		IF NOT EXISTS (
			SELECT 1 FROM entity_kind
			WHERE key = kind_key AND (universe_id IS NULL OR universe_id IS NOT DISTINCT FROM NEW.universe_id)
		) THEN
			RAISE EXCEPTION 'relation_type: % is not a kind this predicate''s universe can see', kind_key
				USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_kinds_visible';
		END IF;
	END LOOP;
	-- A transitive predicate chains: the object of one claim is the subject of the next, so
	-- some kind has to be in the range and in the domain, or below one of them. The hierarchy
	-- is what counts, not the arrays: a domain of `tavern` and a range of `place` chains. A
	-- literal predicate has no range and is refused for being transitive by its own CHECK.
	IF NEW.transitive AND NEW.object_kind = 'entity' AND NOT EXISTS (
		SELECT 1
		FROM unnest(NEW.allowed_from) AS d(key)
		CROSS JOIN unnest(NEW.allowed_to) AS r(key)
		WHERE d.key = r.key
			OR EXISTS (
				SELECT 1 FROM entity_kind k
				WHERE k.key = d.key AND (k.universe_id IS NULL OR k.universe_id IS NOT DISTINCT FROM NEW.universe_id)
					AND entity_kind_is_under(k.id, r.key)
			)
			OR EXISTS (
				SELECT 1 FROM entity_kind k
				WHERE k.key = r.key AND (k.universe_id IS NULL OR k.universe_id IS NOT DISTINCT FROM NEW.universe_id)
					AND entity_kind_is_under(k.id, d.key)
			)
	) THEN
		RAISE EXCEPTION 'relation_type: a transitive predicate needs a kind that is both in its range and in its domain'
			USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_transitive_chains';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.relation_type_object_entity() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	-- `relation` joins two entries, so only a predicate whose object is an entry can be its
	-- type; a literal predicate holds a value, and its rows are claims, a later card.
	IF EXISTS (
		SELECT 1 FROM relation_type WHERE id = NEW.relation_type_id AND object_kind <> 'entity'
	) THEN
		RAISE EXCEPTION 'relation: relation_type % has a literal object and cannot connect two entries', NEW.relation_type_id
			USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_object_entity';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.relation_type_object_kind_frozen() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF NEW.object_kind <> OLD.object_kind AND EXISTS (
		SELECT 1 FROM relation WHERE relation_type_id = NEW.id
	) THEN
		RAISE EXCEPTION 'relation_type: % is used by relations and cannot become a literal predicate', NEW.id
			USING ERRCODE = 'check_violation', CONSTRAINT = 'relation_type_object_entity';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER relation_type_symmetric_inverse_trigger BEFORE INSERT OR UPDATE ON public.relation_type FOR EACH ROW EXECUTE FUNCTION public.relation_type_symmetric_inverse();--> statement-breakpoint
CREATE TRIGGER relation_type_kinds_check_trigger BEFORE INSERT OR UPDATE OF allowed_from, allowed_to, universe_id, transitive ON public.relation_type FOR EACH ROW EXECUTE FUNCTION public.relation_type_kinds_check();--> statement-breakpoint
CREATE TRIGGER relation_type_object_kind_frozen_trigger BEFORE UPDATE OF object_kind ON public.relation_type FOR EACH ROW EXECUTE FUNCTION public.relation_type_object_kind_frozen();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER relation_type_inverse_trigger AFTER INSERT OR UPDATE OF inverse_of, universe_id, allowed_from, allowed_to, cardinality ON public.relation_type DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.relation_type_inverse_check();--> statement-breakpoint
CREATE TRIGGER relation_type_object_entity_trigger BEFORE INSERT OR UPDATE OF relation_type_id ON public.relation FOR EACH ROW EXECUTE FUNCTION public.relation_type_object_entity();--> statement-breakpoint
-- The shipped catalogue's characteristics. Every key was set once by the baseline and is
-- never renamed, so this names rows by key. Only the ones that are true of the predicate in
-- any world are set: a claim of any of them holds over time (the one exception is `parent_of`,
-- which a birth does not end), `located in` and `part of` take one value at a time, `part of` is
-- containment and chains, and `ally of` reads the same from both ends. A universe's own types are
-- untouched: they come out of this migration exactly as they went in, with no characteristics.
UPDATE "relation_type" SET "temporal" = true WHERE "universe_id" IS NULL AND "key" IN ('ally_of', 'appointed', 'commands', 'employs', 'located_in', 'member_of', 'owns', 'part_of', 'protects');--> statement-breakpoint
UPDATE "relation_type" SET "functional" = true WHERE "universe_id" IS NULL AND "key" IN ('located_in', 'part_of');--> statement-breakpoint
UPDATE "relation_type" SET "transitive" = true WHERE "universe_id" IS NULL AND "key" = 'part_of';--> statement-breakpoint
UPDATE "relation_type" SET "symmetric" = true, "inverse_of" = "id" WHERE "universe_id" IS NULL AND "key" = 'ally_of';--> statement-breakpoint
-- The inverse trigger is deferred, and the migrator runs every migration in one transaction. A
-- later migration in the same run that altered `relation_type` would fail with "cannot ALTER
-- TABLE because it has pending trigger events" if the UPDATE above left one queued, so they are
-- run here, now, and an inconsistent pair would fail this migration and not the next one.
SET CONSTRAINTS "relation_type_inverse_trigger" IMMEDIATE;
