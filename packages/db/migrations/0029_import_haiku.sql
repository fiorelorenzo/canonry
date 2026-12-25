-- LOR-1792: imports are read by Claude Haiku 5.5, Lorenzo's choice of 25 December; the
-- measurement and the way back are in docs/models.md. Gateway list prices of that day.
UPDATE "model_config" SET "active" = false, "updated_at" = now() WHERE "purpose" = 'import' AND "active";--> statement-breakpoint
INSERT INTO "model_config" ("purpose", "provider", "model_id", "active", "params")
VALUES ('import', 'anthropic', 'claude-haiku-5.5', true, '{"currency": "USD", "pricePerInputMTok": 0.10, "pricePerOutputMTok": 0.50, "pricePerCacheWriteMTok": 0.125, "pricePerCachedInputMTok": 0.01}');
