-- LOR-1323 (decision B897): the prices and the included credits. LOR-2027: what an import is
-- quoted in.
ALTER TABLE "user_billing" RENAME COLUMN "warm_reset_at" TO "lines_reset_at";--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "free_import_pages" integer DEFAULT 200 NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_hold" ADD COLUMN "free_pages" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "import_job" ADD COLUMN "document_pages" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- A free account's month starts over at its next read, rather than on the 1st after the last
-- time its preparation line did, so nobody keeps the old grant or waits for the new one.
UPDATE "user_billing" SET "lines_reset_at" = 'epoch' WHERE "plan" = 'free';--> statement-breakpoint
-- An account's free imported pages are its first 200: those already charged count.
UPDATE "user_billing" AS "b" SET "free_import_pages" = greatest(200 - "spent"."pages", 0)
FROM (
	SELECT "user_id", count(*) AS "pages" FROM "credit_transaction"
	WHERE "kind" = 'spend' AND "operation" = 'import.document'
	GROUP BY "user_id"
) AS "spent"
WHERE "spent"."user_id" = "b"."user_id";--> statement-breakpoint
UPDATE "operation_price" SET "label" = 'Import extraction, per page' WHERE "operation" = 'import.document';--> statement-breakpoint
-- Only a price the product shipped with moves: one an admin chose stays.
WITH "repriced" ("operation", "shipped", "credits", "notes") AS (
	VALUES
		('import.document', 0.1916, 2.0000, 'One imported page. A document of the export (a page, note, article or file) counts one for every started 10,000 characters of its text, a PDF page with none counting as 2,500. An account''s first 200 are not charged.'),
		('image.scene', 4.0000, 6.0000, 'Issue #258: one wide (16:9) image for an entry body, priced above a portrait because the measured model costs EUR 0.0259 an image against a portrait''s EUR 0.0043. See docs/models.md.'),
		('audio.layer', 3.0000, 12.0000, 'An ambient pack costs 12 credits per generated layer.')
), "moved" AS (
	UPDATE "operation_price" AS "p"
	SET "credits" = "r"."credits", "notes" = "r"."notes", "updated_at" = now(), "updated_by" = NULL
	FROM "repriced" AS "r"
	WHERE "p"."operation" = "r"."operation" AND "p"."credits" = "r"."shipped"
	RETURNING "p"."operation", "r"."shipped", "p"."credits"
)
INSERT INTO "operation_price_change" ("operation", "old_credits", "new_credits")
SELECT "operation", "shipped", "credits" FROM "moved";--> statement-breakpoint
UPDATE "operation_price"
SET "notes" = 'Free to the user: only the generation of each resulting layer is priced. Kind is generation rather than reading because a model does write something here, it just is not what gets billed.'
WHERE "operation" = 'audio.layers_parse';
