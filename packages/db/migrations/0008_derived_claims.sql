CREATE TABLE "claim_premise" (
	"claim_id" uuid NOT NULL,
	"premise_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "claim_premise_claim_id_premise_id_pk" PRIMARY KEY("claim_id","premise_id"),
	CONSTRAINT "claim_premise_position_valid" CHECK ("claim_premise"."position" >= 0),
	CONSTRAINT "claim_premise_not_self" CHECK ("claim_premise"."claim_id" <> "claim_premise"."premise_id")
);
--> statement-breakpoint
ALTER TABLE "claim" ADD COLUMN "rule" text;--> statement-breakpoint
ALTER TABLE "claim_premise" ADD CONSTRAINT "claim_premise_claim_id_claim_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claim"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_premise" ADD CONSTRAINT "claim_premise_premise_id_claim_id_fk" FOREIGN KEY ("premise_id") REFERENCES "public"."claim"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_premise_premise_idx" ON "claim_premise" USING btree ("premise_id");--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_derived_has_rule" CHECK (("claim"."source_kind" = 'derived') = ("claim"."rule" is not null));--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_rule_known" CHECK ("claim"."rule" is null or "claim"."rule" in ('inverse', 'symmetric', 'transitive'));--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_derived_shape" CHECK ("claim"."source_kind" <> 'derived' or ("claim"."object_entity_id" is not null and "claim"."source_revision_id" is null and "claim"."proposal_id" is null and "claim"."author_kind" = 'human'));--> statement-breakpoint
-- LOR-1236 (decisions B70 to B72): nothing derived outlives a premise, whoever writes the change.
-- A derived claim is a function of the claims it stands on (`claim_premise`), so when one of them
-- is deleted, retracted or superseded, or says something else or over other sessions, every claim
-- derived from it is deleted, and their own dependents the same way. What is still derivable some
-- other way is written again by `refreshDerivedClaims` (packages/db/src/queries/derived-claims.ts),
-- which every writer of claims calls; this trigger is the guarantee that a writer that does not
-- is only ever late, never wrong. A derived claim has no history of its own: one that is no longer
-- active is deleted too.
CREATE FUNCTION public.claim_drop_derived_dependents() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	-- A premise row goes when its derived claim goes, when the claim is rewritten onto other
	-- premises (the premise claim still exists: nothing to do), or when the premise claim itself
	-- was deleted, by anything, a cascade of an entry or of a universe included: then the derived
	-- claim goes too, and its own dependents the same way. An AFTER trigger on the premise row and
	-- not a BEFORE trigger on the claim, because a BEFORE trigger that deletes other claims fails
	-- when the same statement is deleting them ("tuple to be updated was already modified").
	IF NOT EXISTS (SELECT 1 FROM claim WHERE id = OLD.premise_id) THEN
		DELETE FROM claim WHERE id = OLD.claim_id AND source_kind = 'derived';
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER claim_drop_derived_dependents_trigger AFTER DELETE ON public.claim_premise FOR EACH ROW EXECUTE FUNCTION public.claim_drop_derived_dependents();
--> statement-breakpoint
CREATE FUNCTION public.claim_derived_follows_premises() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF NEW.source_kind = 'derived' AND NEW.status <> 'active' THEN
		DELETE FROM claim WHERE id = NEW.id;
	ELSE
		DELETE FROM claim
		WHERE source_kind = 'derived'
			AND id IN (SELECT claim_id FROM claim_premise WHERE premise_id = NEW.id);
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER claim_derived_follows_premises_trigger AFTER UPDATE OF status, valid_from, valid_to, predicate_id, subject_entity_id, object_entity_id ON public.claim FOR EACH ROW WHEN (
	OLD.status IS DISTINCT FROM NEW.status
	OR OLD.valid_from IS DISTINCT FROM NEW.valid_from
	OR OLD.valid_to IS DISTINCT FROM NEW.valid_to
	OR OLD.predicate_id IS DISTINCT FROM NEW.predicate_id
	OR OLD.subject_entity_id IS DISTINCT FROM NEW.subject_entity_id
	OR OLD.object_entity_id IS DISTINCT FROM NEW.object_entity_id
) EXECUTE FUNCTION public.claim_derived_follows_premises();
--> statement-breakpoint
-- A derived claim that stands on nothing could never be retracted, so one is refused at commit
-- (deferred: the premises are written after the claim, in the same transaction).
CREATE FUNCTION public.claim_derived_has_premises() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF EXISTS (SELECT 1 FROM claim WHERE id = NEW.id)
		AND NOT EXISTS (SELECT 1 FROM claim_premise WHERE claim_id = NEW.id) THEN
		RAISE EXCEPTION 'claim: derived claim % has no premises', NEW.id
			USING ERRCODE = 'check_violation', CONSTRAINT = 'claim_derived_has_premises';
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER claim_derived_has_premises_trigger AFTER INSERT ON public.claim DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.source_kind = 'derived') EXECUTE FUNCTION public.claim_derived_has_premises();
--> statement-breakpoint
-- Guardrail 6: a derived claim is not canon anybody wrote, so it is never a revelation. What a
-- player learns of a derived claim they learn through the claims it stands on, if the GM reveals
-- those.
CREATE FUNCTION public.revelation_claim_not_derived() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF EXISTS (SELECT 1 FROM claim WHERE id = NEW.claim_id AND source_kind = 'derived') THEN
		RAISE EXCEPTION 'revelation: claim % is derived and is never revealed', NEW.claim_id
			USING ERRCODE = 'check_violation', CONSTRAINT = 'revelation_claim_not_derived';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER revelation_claim_not_derived_trigger BEFORE INSERT OR UPDATE OF claim_id ON public.revelation FOR EACH ROW WHEN (NEW.claim_id IS NOT NULL) EXECUTE FUNCTION public.revelation_claim_not_derived();
