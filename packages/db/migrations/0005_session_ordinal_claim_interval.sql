DROP INDEX "claim_entity_active_key";--> statement-breakpoint
DROP INDEX "claim_literal_active_key";--> statement-breakpoint
ALTER TABLE "claim" ADD COLUMN "valid_from" integer;--> statement-breakpoint
ALTER TABLE "claim" ADD COLUMN "valid_to" integer;--> statement-breakpoint
ALTER TABLE "claim" ADD COLUMN "valid_label" text;--> statement-breakpoint
ALTER TABLE "entity" ADD COLUMN "session_ordinal" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "entity_universe_session_ordinal_key" ON "entity" USING btree ("universe_id","session_ordinal") WHERE "entity"."session_ordinal" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "claim_entity_active_key" ON "claim" USING btree ("predicate_id","subject_entity_id","object_entity_id","source_kind",coalesce("valid_from", 0),coalesce("valid_to", 2147483647)) WHERE "claim"."status" = 'active' and "claim"."object_entity_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "claim_literal_active_key" ON "claim" USING btree ("predicate_id","subject_entity_id",md5("object_literal"::text),"source_kind",coalesce("source_revision_id", '00000000-0000-0000-0000-000000000000'::uuid),coalesce("span_start", -1),coalesce("valid_from", 0),coalesce("valid_to", 2147483647)) WHERE "claim"."status" = 'active' and "claim"."object_literal" is not null;--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_valid_from_positive" CHECK ("claim"."valid_from" is null or "claim"."valid_from" >= 1);--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_valid_to_positive" CHECK ("claim"."valid_to" is null or "claim"."valid_to" >= 1);--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_interval_ordered" CHECK ("claim"."valid_from" is null or "claim"."valid_to" is null or "claim"."valid_from" <= "claim"."valid_to");--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_valid_label_shape" CHECK ("claim"."valid_label" is null or (length(btrim("claim"."valid_label")) > 0 and length("claim"."valid_label") <= 200));--> statement-breakpoint
ALTER TABLE "entity" ADD CONSTRAINT "entity_session_ordinal_positive" CHECK ("entity"."session_ordinal" is null or "entity"."session_ordinal" >= 1);--> statement-breakpoint
-- Every session that exists gets its number, in the order the world already implies: a session
-- the table has played is ordered by when it was first confirmed to the players (its own
-- revelation, or the first thing revealed in it, which is what `publishWorld` writes in plan
-- order and what the diary calls "revealed at"), the sessions nothing has revealed yet come
-- after them in the order they were created, and the rest of a tie is the number at the end of
-- the slug (`session-2` before `session-10`), then the slug, then the id. One universe's
-- sessions are numbered from 1 without gaps. No claim has an interval yet, so every claim stays
-- open-ended, which is what it meant.
UPDATE "entity" e SET "session_ordinal" = o.n
FROM (
	SELECT s.id, row_number() OVER (
		PARTITION BY s.universe_id
		ORDER BY (f.first_at IS NULL), f.first_at, s.created_at,
			(regexp_match(s.slug, '(\d+)$'))[1]::numeric NULLS LAST, s.slug, s.id
	) AS n
	FROM "entity" s
	LEFT JOIN LATERAL (
		SELECT min(r.confirmed_at) AS first_at FROM "revelation" r
		WHERE r.confirmed_at IS NOT NULL
			AND (r.session_entity_id = s.id OR (r.kind = 'entity' AND r.entity_id = s.id))
	) f ON true
	WHERE entity_kind_is_under(s.kind_id, 'session')
) o
WHERE e.id = o.id;--> statement-breakpoint
-- A session has an ordinal and nothing else does, and the database is where that is held for
-- every writer. A session created without one gets the next number in its universe: past every
-- ordinal a session has and every session number a claim's interval names, so the number of a
-- session that was deleted is not handed to a new one that the claims it ended would then mean.
-- Changing one is refused when it would move the session across a number an active claim's
-- interval ends at (the claim would hold at other sessions than it did), and the unique index
-- refuses a number another session has. One advisory lock per universe serializes the numbering
-- against another session being created and against a claim being given an interval.
CREATE FUNCTION public.entity_session_ordinal() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
	crossed integer;
BEGIN
	IF NOT entity_kind_is_under(NEW.kind_id, 'session') THEN
		IF NEW.session_ordinal IS NOT NULL THEN
			RAISE EXCEPTION 'entity: % is not a session and has no ordinal', NEW.id
				USING ERRCODE = 'check_violation', CONSTRAINT = 'entity_session_ordinal_only_sessions';
		END IF;
		RETURN NEW;
	END IF;
	PERFORM pg_advisory_xact_lock(hashtextextended('canonry:session-ordinal:' || NEW.universe_id::text, 0));
	IF NEW.session_ordinal IS NULL THEN
		IF TG_OP = 'UPDATE' AND OLD.session_ordinal IS NOT NULL THEN
			RAISE EXCEPTION 'entity: session % cannot lose its ordinal', NEW.id
				USING ERRCODE = 'check_violation', CONSTRAINT = 'entity_session_ordinal_required';
		END IF;
		SELECT greatest(
			coalesce((SELECT max(session_ordinal) FROM entity WHERE universe_id = NEW.universe_id), 0),
			coalesce((SELECT max(greatest(coalesce(valid_from, 0), coalesce(valid_to, 0))) FROM claim WHERE universe_id = NEW.universe_id), 0)
		) + 1 INTO NEW.session_ordinal;
	ELSIF TG_OP = 'UPDATE' AND OLD.session_ordinal IS NOT NULL AND NEW.session_ordinal <> OLD.session_ordinal THEN
		SELECT count(*) INTO crossed FROM claim
		WHERE universe_id = NEW.universe_id AND status = 'active'
			AND ((valid_from BETWEEN least(OLD.session_ordinal, NEW.session_ordinal) AND greatest(OLD.session_ordinal, NEW.session_ordinal))
				OR (valid_to BETWEEN least(OLD.session_ordinal, NEW.session_ordinal) AND greatest(OLD.session_ordinal, NEW.session_ordinal)));
		IF crossed > 0 THEN
			RAISE EXCEPTION 'entity: moving session % from % to % would change what % claim(s) mean', NEW.id, OLD.session_ordinal, NEW.session_ordinal, crossed
				USING ERRCODE = 'check_violation', CONSTRAINT = 'entity_session_ordinal_claim_bounds';
		END IF;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER entity_session_ordinal_trigger BEFORE INSERT OR UPDATE OF kind_id, session_ordinal ON public.entity FOR EACH ROW EXECUTE FUNCTION public.entity_session_ordinal();--> statement-breakpoint
CREATE FUNCTION public.claim_interval_lock() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	PERFORM pg_advisory_xact_lock_shared(hashtextextended('canonry:session-ordinal:' || NEW.universe_id::text, 0));
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER claim_interval_lock_trigger BEFORE INSERT OR UPDATE OF valid_from, valid_to ON public.claim FOR EACH ROW WHEN (NEW.valid_from IS NOT NULL OR NEW.valid_to IS NOT NULL) EXECUTE FUNCTION public.claim_interval_lock();
