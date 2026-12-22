DROP INDEX "entity_source_ref_external_key";--> statement-breakpoint
ALTER TABLE "entity_source_ref" ADD COLUMN "universe_id" uuid;--> statement-breakpoint
-- A record was always written for one entry, so its world is that entry's.
UPDATE "entity_source_ref" SET "universe_id" = "entity"."universe_id" FROM "entity" WHERE "entity"."id" = "entity_source_ref"."entity_id";--> statement-breakpoint
ALTER TABLE "entity_source_ref" ALTER COLUMN "universe_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "entity_source_ref" ADD CONSTRAINT "entity_source_ref_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entity_source_ref_external_key" ON "entity_source_ref" USING btree ("universe_id","source_system","external_id");--> statement-breakpoint
-- An import in another world moved some records away. The world that lost one still has the
-- accepted proposals that wrote it, so a path with no record gets the first of them back.
INSERT INTO "entity_source_ref" ("universe_id", "entity_id", "source_system", "external_id", "content_hash", "last_import_job_id", "last_seen_at")
SELECT DISTINCT ON (r."universe_id", j."source_type", s."path")
	r."universe_id", r."entity_id", j."source_type", s."path",
	-- On the entry that got the file first, with what was last seen of it.
	first_value(s."hash") OVER latest, first_value(j."id") OVER latest,
	coalesce(first_value(p."decided_at") OVER latest, now())
FROM "proposal" p
JOIN "revision" r ON r."id" = p."applied_revision_id"
JOIN "proposal_plan" pl ON pl."id" = p."plan_id"
JOIN "import_job" j ON j."id" = pl."import_job_id"
CROSS JOIN LATERAL (
	SELECT p."evidence"->'sourceRef'->>'path' AS "path", p."evidence"->>'contentHash' AS "hash"
	UNION ALL
	SELECT folded->'sourceRef'->>'path', folded->>'contentHash'
	FROM jsonb_array_elements(
		CASE WHEN jsonb_typeof(p."evidence"->'foldedSources') = 'array' THEN p."evidence"->'foldedSources' ELSE '[]'::jsonb END
	) AS folded
) s
WHERE s."path" IS NOT NULL AND s."hash" <> ''
	AND NOT EXISTS (
		SELECT 1 FROM "entity_source_ref" e
		WHERE e."universe_id" = r."universe_id" AND e."source_system" = j."source_type" AND e."external_id" = s."path"
	)
WINDOW latest AS (PARTITION BY r."universe_id", j."source_type", s."path" ORDER BY p."decided_at" DESC NULLS LAST)
ORDER BY r."universe_id", j."source_type", s."path", p."decided_at";
