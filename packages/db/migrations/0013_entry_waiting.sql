ALTER TABLE "entry_reading" ADD COLUMN "waiting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "canon_save_job" ADD COLUMN "reading_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- LOR-1303: entries saved with generation off before this column existed. The job of such a save
-- recorded it, so an entry whose last reading was skipped that way waits like any saved since.
INSERT INTO "entry_reading" ("entity_id", "universe_id", "sentences", "unresolved", "version", "waiting")
SELECT DISTINCT off."entity_id", off."universe_id", '[]'::jsonb, '[]'::jsonb, 0, true
FROM "canon_save_job" off
WHERE off."reading_outcome" ->> 'status' = 'ai-disabled'
	AND NOT EXISTS (
		SELECT 1 FROM "canon_save_job" later
		WHERE later."entity_id" = off."entity_id"
			AND later."reading_outcome" ->> 'status' = 'applied'
			AND later."finished_at" > off."finished_at"
	)
ON CONFLICT ("entity_id") DO UPDATE SET "waiting" = true;
