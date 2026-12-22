DROP INDEX "entity_source_ref_external_key";--> statement-breakpoint
ALTER TABLE "entity_source_ref" ADD COLUMN "universe_id" uuid;--> statement-breakpoint
-- A record was always written for one entry, so its world is that entry's.
UPDATE "entity_source_ref" SET "universe_id" = "entity"."universe_id" FROM "entity" WHERE "entity"."id" = "entity_source_ref"."entity_id";--> statement-breakpoint
ALTER TABLE "entity_source_ref" ALTER COLUMN "universe_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "entity_source_ref" ADD CONSTRAINT "entity_source_ref_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entity_source_ref_external_key" ON "entity_source_ref" USING btree ("universe_id","source_system","external_id");