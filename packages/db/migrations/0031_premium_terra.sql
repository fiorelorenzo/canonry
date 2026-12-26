-- LOR-2013: answers, drafts and completed entries are written by GPT-6.1 Terra at its `low`
-- reasoning level; the measurement and the way back are in docs/models.md. Gateway list prices of
-- 26 December 2026.
-- Only the row the product shipped with moves: a model an admin chose stays, and so does a custom
-- credit rate.
WITH "replaced" AS (
	UPDATE "model_config" SET "active" = false, "updated_at" = now()
	WHERE "purpose" = 'premium' AND "active" AND "provider" = 'openai' AND "model_id" = 'gpt-5.4'
	RETURNING "params"
)
INSERT INTO "model_config" ("purpose", "provider", "model_id", "active", "params")
SELECT 'premium', 'openai', 'gpt-6.1-terra', true,
	'{"currency": "USD", "pricePerInputMTok": 1.00, "pricePerOutputMTok": 5.00, "pricePerCacheWriteMTok": 1.25, "pricePerCachedInputMTok": 0.05, "reasoning": "low"}'::jsonb
		|| jsonb_strip_nulls(jsonb_build_object('creditsPerEur', "params"->'creditsPerEur'))
FROM "replaced";
