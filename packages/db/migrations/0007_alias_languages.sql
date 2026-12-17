CREATE FUNCTION public.entity_aliases_valid(aliases jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    AS $$
  -- LOR-1232 (B50): the shape of `entity.aliases` and `revision.aliases`: an array of
  -- { "text": non-blank string, "language": null or a two or three letter lower-case primary
  -- subtag } and nothing else. A CASE rather than an AND, because Postgres is free to evaluate
  -- the second operand first and jsonb_array_elements raises on anything that is not an array.
  select case
    when jsonb_typeof(aliases) <> 'array' then false
    else not exists (
      select 1
      from jsonb_array_elements(aliases) a
      where jsonb_typeof(a) <> 'object'
         or (a - 'text' - 'language') <> '{}'::jsonb
         or coalesce(jsonb_typeof(a -> 'text'), '') <> 'string'
         or btrim(a ->> 'text') = ''
         or case coalesce(jsonb_typeof(a -> 'language'), '')
              when 'null' then false
              when 'string' then (a ->> 'language') !~ '^[a-z]{2,3}$'
              else true
            end
    )
  end
$$;--> statement-breakpoint
DROP INDEX "entity_aliases_gin_idx";--> statement-breakpoint
ALTER TABLE "entity" ALTER COLUMN "aliases" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "entity" ALTER COLUMN "aliases" SET DATA TYPE jsonb USING to_jsonb("aliases");--> statement-breakpoint
ALTER TABLE "entity" ALTER COLUMN "aliases" SET DEFAULT '[]'::jsonb;--> statement-breakpoint
ALTER TABLE "revision" ALTER COLUMN "aliases" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "revision" ALTER COLUMN "aliases" SET DATA TYPE jsonb USING to_jsonb("aliases");--> statement-breakpoint
ALTER TABLE "revision" ALTER COLUMN "aliases" SET DEFAULT '[]'::jsonb;--> statement-breakpoint
-- Every existing alias becomes `{ "text": ..., "language": null }`: untagged. A language is the
-- evidence the import resolver trusts (B52), and an alias's own language is not the entry's: the
-- sample world's inn is English and "Il Ratto Dorato" is one of its aliases. The GM tags them.
UPDATE "entity" SET "aliases" = (
  SELECT coalesce(jsonb_agg(
    jsonb_build_object('text', t.alias, 'language', 'null'::jsonb) ORDER BY t.position
  ), '[]'::jsonb)
  FROM jsonb_array_elements_text("entity"."aliases") WITH ORDINALITY AS t(alias, position)
  WHERE btrim(t.alias) <> ''
)
WHERE jsonb_array_length("aliases") > 0;--> statement-breakpoint
UPDATE "revision" SET "aliases" = (
  SELECT coalesce(jsonb_agg(
    jsonb_build_object('text', t.alias, 'language', 'null'::jsonb) ORDER BY t.position
  ), '[]'::jsonb)
  FROM jsonb_array_elements_text("revision"."aliases") WITH ORDINALITY AS t(alias, position)
  WHERE btrim(t.alias) <> ''
)
WHERE jsonb_array_length("aliases") > 0;--> statement-breakpoint
ALTER TABLE "entity" ADD CONSTRAINT "entity_aliases_valid" CHECK (entity_aliases_valid("entity"."aliases"));--> statement-breakpoint
ALTER TABLE "revision" ADD CONSTRAINT "revision_aliases_valid" CHECK (entity_aliases_valid("revision"."aliases"));
