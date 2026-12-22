CREATE TABLE "revealed_claim" (
	"claim_id" uuid PRIMARY KEY NOT NULL,
	"successor_claim_id" uuid,
	"universe_id" uuid NOT NULL,
	"subject_entity_id" uuid NOT NULL,
	"object_entity_id" uuid,
	"subject_name" text NOT NULL,
	"object_name" text,
	"subject_kind" text NOT NULL,
	"object_kind" text,
	"source_kind" "claim_source_kind" NOT NULL,
	"author_kind" "author_kind" NOT NULL,
	"predicate_key" text NOT NULL,
	"predicate_shipped" boolean NOT NULL,
	"label" text NOT NULL,
	"inverse_label" text NOT NULL,
	"translations" jsonb NOT NULL,
	"value" jsonb,
	"valid_from" integer,
	"valid_to" integer,
	"source_entity_id" uuid,
	"source_body" text,
	"span_start" integer,
	"span_end" integer,
	"revealed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"secrets_pending" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "revealed_entry" (
	"entity_id" uuid PRIMARY KEY NOT NULL,
	"universe_id" uuid NOT NULL,
	"name" text NOT NULL,
	"aliases" jsonb NOT NULL,
	"kind_key" text NOT NULL,
	"root_kind_key" text NOT NULL,
	"kind_label" text,
	"kind_translations" jsonb NOT NULL,
	"body" text NOT NULL,
	"links" jsonb NOT NULL,
	"image_ids" jsonb NOT NULL,
	"cover_asset_id" uuid,
	"revealed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"secrets_pending" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "revelation" DROP CONSTRAINT "revelation_claim_id_claim_id_fk";
--> statement-breakpoint
ALTER TABLE "revelation" ADD COLUMN "session_name" text;--> statement-breakpoint
ALTER TABLE "revealed_claim" ADD CONSTRAINT "revealed_claim_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revealed_claim" ADD CONSTRAINT "revealed_claim_subject_entity_id_entity_id_fk" FOREIGN KEY ("subject_entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revealed_claim" ADD CONSTRAINT "revealed_claim_object_entity_id_entity_id_fk" FOREIGN KEY ("object_entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revealed_claim" ADD CONSTRAINT "revealed_claim_source_entity_id_entity_id_fk" FOREIGN KEY ("source_entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revealed_entry" ADD CONSTRAINT "revealed_entry_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revealed_entry" ADD CONSTRAINT "revealed_entry_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "revealed_claim_subject_idx" ON "revealed_claim" USING btree ("subject_entity_id");--> statement-breakpoint
CREATE INDEX "revealed_claim_object_idx" ON "revealed_claim" USING btree ("object_entity_id");--> statement-breakpoint
CREATE INDEX "revealed_claim_source_idx" ON "revealed_claim" USING btree ("source_entity_id");
--> statement-breakpoint
-- LOR-1583. What players read today becomes the version they keep reading until the GM reveals
-- again. Claim spans count UTF-16 code units, as JavaScript does, and Postgres counts characters,
-- so two helpers, dropped at the end, translate between them.
CREATE FUNCTION canonry_utf16_length(source text) RETURNS integer LANGUAGE sql AS $$
	SELECT coalesce(sum(CASE WHEN ascii(c) > 65535 THEN 2 ELSE 1 END), 0)::int
	FROM unnest(string_to_array(source, NULL)) AS c
$$;--> statement-breakpoint
CREATE FUNCTION canonry_utf16_slice(source text, span_start integer, span_end integer) RETURNS text LANGUAGE sql AS $$
	SELECT coalesce(string_agg(c, '' ORDER BY i), '')
	FROM (
		SELECT c, i, sum(CASE WHEN ascii(c) > 65535 THEN 2 ELSE 1 END) OVER (ORDER BY i)
			- CASE WHEN ascii(c) > 65535 THEN 2 ELSE 1 END AS at
		FROM unnest(string_to_array(source, NULL)) WITH ORDINALITY AS t(c, i)
	) units
	WHERE at >= span_start AND at < span_end
$$;--> statement-breakpoint
UPDATE "revelation" r SET "session_name" = s."name" FROM "entity" s WHERE s."id" = r."session_entity_id";--> statement-breakpoint
-- Every entry the players have discovered, and every session their diary shows because something
-- was revealed in it: the diary prints its recap today. A session of the second sort gets no
-- pictures, which the players' image route never served for it.
INSERT INTO "revealed_entry" ("entity_id", "universe_id", "name", "aliases", "kind_key", "root_kind_key", "kind_label", "kind_translations", "body", "links", "image_ids", "cover_asset_id")
SELECT e."id", e."universe_id", e."name", e."aliases", k."key", entity_kind_root_key(e."kind_id"),
	CASE WHEN k."universe_id" IS NOT NULL THEN k."label" END,
	coalesce((SELECT jsonb_object_agg(l."locale", l."label") FROM "entity_kind_label" l WHERE l."entity_kind_id" = k."id"), '{}'::jsonb),
	e."body",
	coalesce((
		SELECT jsonb_agg(jsonb_build_object('written', w."written", 'entityId', t."id", 'kind', entity_kind_root_key(t."kind_id")))
		FROM (SELECT DISTINCT btrim(m[1]) AS "written" FROM regexp_matches(e."body", '\[\[([^\]\n]+)\]\]', 'g') AS m) w
		CROSS JOIN LATERAL (
			SELECT t."id", t."kind_id" FROM "entity" t
			WHERE t."universe_id" = e."universe_id" AND t."visibility" <> 'gm_only' AND (
				lower(t."name") = lower(w."written") OR (
					EXISTS (SELECT 1 FROM "revelation" r WHERE r."entity_id" = t."id" AND r."kind" = 'entity' AND r."confirmed_at" IS NOT NULL)
					AND EXISTS (SELECT 1 FROM jsonb_array_elements(t."aliases") a WHERE lower(a ->> 'text') = lower(w."written"))
				)
			)
			ORDER BY (lower(t."name") = lower(w."written")) DESC, t."created_at"
			LIMIT 1
		) t
	), '[]'::jsonb),
	CASE WHEN own."revealed" THEN coalesce((
		SELECT jsonb_agg(a."id" ORDER BY a."created_at") FROM "media_asset" a WHERE a."entity_id" = e."id" AND NOT a."gm_only"
	), '[]'::jsonb) ELSE '[]'::jsonb END,
	CASE WHEN own."revealed" THEN e."cover_asset_id" END
FROM "entity" e
JOIN "entity_kind" k ON k."id" = e."kind_id"
CROSS JOIN LATERAL (
	SELECT EXISTS (SELECT 1 FROM "revelation" r WHERE r."entity_id" = e."id" AND r."kind" = 'entity' AND r."confirmed_at" IS NOT NULL) AS "revealed"
) own
WHERE own."revealed" OR (
	entity_kind_is_under(e."kind_id", 'session')
	AND EXISTS (SELECT 1 FROM "revelation" r WHERE r."session_entity_id" = e."id" AND r."confirmed_at" IS NOT NULL)
);--> statement-breakpoint
-- A revealed claim as the players read it today. One read from a sentence is kept while the
-- entry still holds that sentence (where it sits now, so a fence around it is seen); a migrated
-- `statement` whose sentence has gone is kept too, unless the entry has a fence, where what
-- became of the sentence cannot be told.
INSERT INTO "revealed_claim" ("claim_id", "universe_id", "subject_entity_id", "object_entity_id", "subject_name", "object_name", "subject_kind", "object_kind", "source_kind", "author_kind", "predicate_key", "predicate_shipped", "label", "inverse_label", "translations", "value", "valid_from", "valid_to", "source_entity_id", "source_body", "span_start", "span_end")
SELECT c."id", c."universe_id", c."subject_entity_id", c."object_entity_id", s."name", o."name",
	entity_kind_root_key(s."kind_id"), CASE WHEN o."id" IS NOT NULL THEN entity_kind_root_key(o."kind_id") END,
	c."source_kind", c."author_kind", rt."key", rt."universe_id" IS NULL, rt."label", rt."inverse_label",
	coalesce((
		SELECT jsonb_object_agg(l."locale", jsonb_build_object('label', l."label", 'inverseLabel', l."inverse_label"))
		FROM "relation_type_label" l WHERE l."relation_type_id" = rt."id"
	), '{}'::jsonb),
	c."object_literal", c."valid_from", c."valid_to", src."id",
	CASE WHEN said."at" > 0 THEN src."body" ELSE rev."body" END,
	CASE WHEN said."at" > 0 THEN canonry_utf16_length(left(src."body", said."at" - 1)) ELSE c."span_start" END,
	CASE WHEN said."at" > 0 THEN canonry_utf16_length(left(src."body", said."at" - 1)) + c."span_end" - c."span_start" ELSE c."span_end" END
FROM "claim" c
JOIN "relation_type" rt ON rt."id" = c."predicate_id"
JOIN "entity" s ON s."id" = c."subject_entity_id"
LEFT JOIN "entity" o ON o."id" = c."object_entity_id"
LEFT JOIN "revision" rev ON rev."id" = c."source_revision_id"
LEFT JOIN "entity" src ON src."id" = rev."entity_id"
LEFT JOIN LATERAL (
	SELECT position(canonry_utf16_slice(rev."body", c."span_start", c."span_end") IN src."body") AS "at"
	WHERE rev."id" IS NOT NULL
) said ON true
WHERE c."status" = 'active'
	AND EXISTS (SELECT 1 FROM "revelation" r WHERE r."claim_id" = c."id" AND r."kind" = 'claim' AND r."confirmed_at" IS NOT NULL)
	AND (rev."id" IS NULL OR said."at" > 0 OR (rt."key" = 'statement' AND src."body" !~ ':::(secret|gmnote)'));--> statement-breakpoint
DROP FUNCTION canonry_utf16_slice(text, integer, integer);--> statement-breakpoint
DROP FUNCTION canonry_utf16_length(text);--> statement-breakpoint
-- The fail-closed half of a withdrawal (`revealed_entry.secrets_pending`).
CREATE FUNCTION revealed_secrets_pending() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	UPDATE "revealed_entry" SET "secrets_pending" = true WHERE "entity_id" = NEW."id";
	UPDATE "revealed_claim" SET "secrets_pending" = true WHERE "source_entity_id" = NEW."id";
	RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "entity_body_secrets_pending" AFTER UPDATE OF "body" ON "entity" FOR EACH ROW
	WHEN (OLD."body" IS DISTINCT FROM NEW."body" AND NEW."body" ~ ':::(secret|gmnote)')
	EXECUTE FUNCTION revealed_secrets_pending();--> statement-breakpoint
-- `revelation.claim_id` lost its foreign key above, so a claim an edit removes keeps what the
-- players were told until the next reveal. Deleting an entry is not an edit: its claims' copies go
-- with it, and so do the revelations nothing stands behind any more.
CREATE FUNCTION revelation_forget_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	DELETE FROM "revelation" r
	WHERE r."universe_id" = OLD."universe_id" AND r."kind" = 'claim'
		AND NOT EXISTS (SELECT 1 FROM "claim" c WHERE c."id" = r."claim_id")
		AND NOT EXISTS (SELECT 1 FROM "revealed_claim" rc WHERE rc."claim_id" = r."claim_id");
	RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "entity_revelation_forget" AFTER DELETE ON "entity" FOR EACH ROW
	EXECUTE FUNCTION revelation_forget_deleted();
