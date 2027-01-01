ALTER TABLE "claim" ADD COLUMN "kept_at" timestamp with time zone;--> statement-breakpoint
-- Readings made before this were already standing on their pages.
UPDATE "claim" SET "kept_at" = "created_at" WHERE "source_kind" = 'reading' AND "status" = 'active';
--> statement-breakpoint
-- The ties people write between a person and a place, or a person and a thing (LOR-2277). Shipped,
-- so a world's own types keep their words: a shipped and a world's type may share one.
INSERT INTO "relation_type" ("universe_id", "key", "label", "inverse_label", "cardinality", "allowed_from", "allowed_to", "functional", "temporal")
VALUES
	(NULL, 'lives_in', 'lives in', 'home of', 'many_to_many', '{character,faction}', '{place}', false, true),
	(NULL, 'works_at', 'works at', 'workplace of', 'many_to_many', '{character}', '{place}', false, true),
	(NULL, 'keeps', 'keeps', 'kept by', 'many_to_many', '{character,faction}', '{item,place}', false, true),
	(NULL, 'born_in', 'born in', 'birthplace of', 'many_to_one', '{character}', '{place}', true, false),
	(NULL, 'died_in', 'died in', 'place of death of', 'many_to_one', '{character}', '{place}', true, false);
--> statement-breakpoint
-- The migrator runs every migration in one transaction, and the insert queued the inverse trigger.
SET CONSTRAINTS "relation_type_inverse_trigger" IMMEDIATE;
