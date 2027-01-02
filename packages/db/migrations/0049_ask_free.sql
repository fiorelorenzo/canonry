CREATE INDEX "model_call_ask_idx" ON "model_call" USING btree ("user_id","created_at") WHERE "model_call"."operation" = 'ask.answer';--> statement-breakpoint
-- What only reads is free (LOR-2285): a question and the checks after a save. Only a price the
-- product shipped with moves: one an admin chose stays.
WITH "freed" ("operation", "shipped", "notes") AS (
	VALUES
		('ask.answer', 2.0000, 'Asking is free (2 January 2027, LOR-2285), under a quiet limit per account.'),
		('propagate.plan', 1.0000, 'Free (LOR-2285): finding what a saved change affects only reads.'),
		('audit.flag', 1.0000, 'Free (LOR-2285): checking a saved change for contradictions only reads.')
), "moved" AS (
	UPDATE "operation_price" AS "p"
	SET "credits" = 0, "notes" = "f"."notes", "updated_at" = now(), "updated_by" = NULL
	FROM "freed" AS "f"
	WHERE "p"."operation" = "f"."operation" AND "p"."credits" = "f"."shipped"
	RETURNING "p"."operation", "f"."shipped"
)
INSERT INTO "operation_price_change" ("operation", "old_credits", "new_credits")
SELECT "operation", "shipped", 0 FROM "moved";
