-- LOR-1893: the embedding model becomes voyage-4-large. Points of the previous model stay where
-- they are and are read until the new model has made each of them again; a choice an admin made
-- for another model is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "model_config" WHERE "purpose" = 'embedding' AND "active"
      AND "provider" = 'alibaba' AND "model_id" = 'qwen3-embedding-4b') THEN
    UPDATE "model_config" SET "active" = false, "updated_at" = now()
      WHERE "purpose" = 'embedding' AND "active";
    INSERT INTO "model_config" ("purpose", "provider", "model_id", "active", "params")
      VALUES ('embedding', 'voyage', 'voyage-4-large', true,
        '{"currency": "USD", "pricePerEmbeddingMTok": 0.12}');
  END IF;
END $$;
