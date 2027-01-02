CREATE TABLE "entry_visit" (
	"user_id" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"visited_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entry_visit_user_id_entity_id_pk" PRIMARY KEY("user_id","entity_id")
);
--> statement-breakpoint
CREATE TABLE "session_unplayed" (
	"entity_id" uuid PRIMARY KEY NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entry_visit" ADD CONSTRAINT "entry_visit_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_visit" ADD CONSTRAINT "entry_visit_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_unplayed" ADD CONSTRAINT "session_unplayed_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entry_visit_user_idx" ON "entry_visit" USING btree ("user_id","visited_at");--> statement-breakpoint
CREATE INDEX "entry_visit_entity_idx" ON "entry_visit" USING btree ("entity_id");
--> statement-breakpoint
-- LOR-2287: two sessions trading places pass through a number past the last one, which this
-- guard would refuse for claims that are no part of the swap. `setSessionOrdinal` asks about the
-- two numbers itself, and says so for its own transaction.
CREATE OR REPLACE FUNCTION public.entity_session_ordinal() RETURNS trigger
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
			coalesce((SELECT max(greatest(coalesce(valid_from, 0), coalesce(valid_to, 0))) FROM claim WHERE universe_id = NEW.universe_id), 0),
			coalesce((SELECT players_session_floor FROM universe WHERE id = NEW.universe_id), 0)
		) + 1 INTO NEW.session_ordinal;
	ELSIF TG_OP = 'UPDATE' AND OLD.session_ordinal IS NOT NULL AND NEW.session_ordinal <> OLD.session_ordinal
		AND coalesce(current_setting('canonry.swapping_sessions', true), '') <> 'on' THEN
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
