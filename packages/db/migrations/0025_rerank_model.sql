-- A new `model_purpose` value cannot be used in the transaction that adds it, and the migrator
-- runs every pending migration in one, so the type is made again with `rerank` in it.
CREATE TYPE "public"."model_purpose_new" AS ENUM ('cheap', 'premium', 'multimodal', 'embedding', 'image', 'rerank');--> statement-breakpoint
ALTER TABLE "model_config" ALTER COLUMN "purpose" TYPE "public"."model_purpose_new" USING "purpose"::text::"public"."model_purpose_new";--> statement-breakpoint
DROP TYPE "public"."model_purpose";--> statement-breakpoint
ALTER TYPE "public"."model_purpose_new" RENAME TO "model_purpose";--> statement-breakpoint
-- The reranker over the passages a search found (LOR-1894). Its cost is what the gateway bills;
-- the price here is for an answer that says none. Deactivating the row turns reranking off.
INSERT INTO "model_config" ("purpose", "provider", "model_id", "active", "params")
  VALUES ('rerank', 'voyage', 'rerank-2.5', true, '{"currency": "USD", "pricePerInputMTok": 0.05}');--> statement-breakpoint
INSERT INTO "operation_price" ("operation", "label", "credits", "kind", "notes")
  VALUES ('search.rerank', 'Search reranking', 0, 'reading', 'Part of a search, and searching your own canon is free.');
