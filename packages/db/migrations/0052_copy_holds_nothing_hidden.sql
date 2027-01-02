ALTER TABLE "revealed_claim" ADD COLUMN "withheld" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "revealed_entry" ADD COLUMN "withheld" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- LOR-2291: copies taken before kept the entry's hidden blocks in their text. Each moves them to
-- `withheld`. A block opens and closes as `@canonry/lang` reads it (`OPEN_FENCE`, `CLOSE_FENCE`),
-- and one never closed runs to the end.
CREATE FUNCTION pg_temp.split_hidden(body text, OUT open text, OUT held text) AS $$
DECLARE
	line text;
	mark text;
	kept text[] := '{}';
	taken text[] := '{}';
	inside boolean := false;
BEGIN
	FOREACH line IN ARRAY string_to_array(body, E'\n') LOOP
		mark := btrim(line, E' \t\r');
		IF inside OR mark ~ '^:::(secret|gmnote)$' THEN
			taken := taken || line;
			inside := NOT inside OR mark <> ':::';
		ELSE
			kept := kept || line;
		END IF;
	END LOOP;
	IF inside THEN taken := taken || ':::'::text; END IF;
	open := btrim(regexp_replace(array_to_string(kept, E'\n'), '\n{3,}', E'\n\n', 'g'), E' \t\r\n');
	held := array_to_string(taken, E'\n');
END $$ LANGUAGE plpgsql;--> statement-breakpoint
-- The length of a text as JavaScript counts it, which a claim's span is in.
CREATE FUNCTION pg_temp.units(said text) RETURNS integer AS $$
	SELECT length(said) + (SELECT count(*)::integer FROM regexp_matches(said, '[\U00010000-\U0010FFFF]', 'g'))
$$ LANGUAGE sql;--> statement-breakpoint
UPDATE "revealed_entry" SET ("body", "withheld") = (SELECT open, held FROM pg_temp.split_hidden("body"))
WHERE "body" ~ '(^|\n)[ \t\r]*:::(secret|gmnote)[ \t\r]*(\n|$)';--> statement-breakpoint
-- A claim's span moves with its sentence. One whose sentence was in a block keeps an empty span,
-- which no player is shown.
DO $$
DECLARE
	copy record;
	parts record;
	first integer;
	last integer;
	sentence text;
	at integer;
BEGIN
	FOR copy IN SELECT "claim_id", "source_body", "span_start", "span_end" FROM "revealed_claim"
		WHERE "source_body" ~ '(^|\n)[ \t\r]*:::(secret|gmnote)[ \t\r]*(\n|$)'
	LOOP
		SELECT * INTO parts FROM pg_temp.split_hidden(copy.source_body);
		first := 0;
		WHILE pg_temp.units(left(copy.source_body, first)) < copy.span_start LOOP first := first + 1; END LOOP;
		last := first;
		WHILE last < length(copy.source_body) AND pg_temp.units(left(copy.source_body, last)) < copy.span_end LOOP last := last + 1; END LOOP;
		sentence := substr(copy.source_body, first + 1, last - first);
		at := CASE WHEN sentence = '' THEN 0 ELSE strpos(parts.open, sentence) END;
		UPDATE "revealed_claim" SET
			"source_body" = parts.open,
			"withheld" = parts.held,
			"span_start" = CASE WHEN at = 0 THEN 0 ELSE pg_temp.units(left(parts.open, at - 1)) END,
			"span_end" = CASE WHEN at = 0 THEN 0 ELSE pg_temp.units(left(parts.open, at - 1) || sentence) END
		WHERE "claim_id" = copy.claim_id;
	END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "revealed_claim" ADD CONSTRAINT "revealed_claim_holds_nothing_hidden" CHECK ("revealed_claim"."source_body" !~ '(^|\n)[ \t\r]*:::(secret|gmnote)[ \t\r]*(\n|$)');--> statement-breakpoint
ALTER TABLE "revealed_entry" ADD CONSTRAINT "revealed_entry_holds_nothing_hidden" CHECK ("revealed_entry"."body" !~ '(^|\n)[ \t\r]*:::(secret|gmnote)[ \t\r]*(\n|$)');