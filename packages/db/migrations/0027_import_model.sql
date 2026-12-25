-- A new `model_purpose` value cannot be used in the transaction that adds it, and the migrator
-- runs every pending migration in one, so the type is made again with `import` in it (LOR-1792).
CREATE TYPE "public"."model_purpose_new" AS ENUM ('cheap', 'premium', 'multimodal', 'embedding', 'image', 'rerank', 'import');--> statement-breakpoint
ALTER TABLE "model_config" ALTER COLUMN "purpose" TYPE "public"."model_purpose_new" USING "purpose"::text::"public"."model_purpose_new";--> statement-breakpoint
DROP TYPE "public"."model_purpose";--> statement-breakpoint
ALTER TYPE "public"."model_purpose_new" RENAME TO "model_purpose";--> statement-breakpoint
-- Reading an import starts on whatever model this deployment's cheap work runs on, so nothing
-- changes until someone moves one of the two.
INSERT INTO "model_config" ("purpose", "provider", "model_id", "active", "params")
  SELECT 'import', "provider", "model_id", true, "params" FROM "model_config"
  WHERE "purpose" = 'cheap' AND "active";
