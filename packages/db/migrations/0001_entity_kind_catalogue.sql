-- LOR-1230: `entity_kind` replaces the six-value `entity_type` enum. The order matters and
-- every step keeps every row: the catalogue and its shipped rows exist first, then each
-- entity is pointed at the shipped kind that carries its old enum value, and only once no
-- entity is left without one is the old column dropped. `SET NOT NULL` below fails the whole
-- migration if any row was missed, which is the loud failure a data migration should have.
CREATE TABLE "entity_kind" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"universe_id" uuid,
	"parent_id" uuid,
	"key" text DEFAULT '' NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entity_kind_universe_key_key" UNIQUE NULLS NOT DISTINCT("universe_id","key"),
	CONSTRAINT "entity_kind_universe_label_key" UNIQUE NULLS NOT DISTINCT("universe_id","label"),
	CONSTRAINT "entity_kind_own_has_parent" CHECK ("universe_id" is null or "parent_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "entity_kind_label" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_kind_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"label" text NOT NULL,
	"author_kind" "author_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entity_kind_label_kind_locale_key" UNIQUE("entity_kind_id","locale")
);
--> statement-breakpoint
ALTER TABLE "entity_kind" ADD CONSTRAINT "entity_kind_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_kind" ADD CONSTRAINT "entity_kind_parent_id_entity_kind_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."entity_kind"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_kind_label" ADD CONSTRAINT "entity_kind_label_entity_kind_id_entity_kind_id_fk" FOREIGN KEY ("entity_kind_id") REFERENCES "public"."entity_kind"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION public.entity_kind_derive_key() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF NEW.key IS NULL OR NEW.key = '' THEN
		NEW.key := trim(both '_' from regexp_replace(
			translate(lower(trim(NEW.label)), 'àáâãäåèéêëìíîïòóôõöùúûüýÿñç', 'aaaaaaeeeeiiiiooooouuuuyync'),
			'[^a-z0-9]+', '_', 'g'
		));
		IF NEW.key = '' THEN
			NEW.key := 'kind_' || substr(md5(NEW.label), 1, 8);
		END IF;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.entity_kind_scope() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
	parent_universe uuid;
BEGIN
	IF TG_OP = 'UPDATE' THEN
		IF NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.universe_id IS DISTINCT FROM OLD.universe_id THEN
			RAISE EXCEPTION 'entity_kind: a kind''s parent and universe never change after it exists';
		END IF;
	END IF;
	IF NEW.parent_id IS NOT NULL THEN
		SELECT universe_id INTO parent_universe FROM entity_kind WHERE id = NEW.parent_id;
		IF parent_universe IS NOT NULL AND parent_universe IS DISTINCT FROM NEW.universe_id THEN
			RAISE EXCEPTION 'entity_kind: parent % is not visible from this kind''s universe', NEW.parent_id;
		END IF;
	END IF;
	IF NEW.universe_id IS NOT NULL AND EXISTS (
		SELECT 1 FROM entity_kind WHERE universe_id IS NULL AND key = NEW.key
	) THEN
		RAISE EXCEPTION 'entity_kind: key % belongs to a shipped kind', NEW.key
			USING ERRCODE = 'check_violation', CONSTRAINT = 'entity_kind_key_not_shipped';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.entity_kind_label_owned_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM entity_kind
		WHERE id = NEW.entity_kind_id AND universe_id IS NOT NULL
	) THEN
		RAISE EXCEPTION 'entity_kind_label: entity_kind % is not a universe''s own kind', NEW.entity_kind_id;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.entity_kind_visible() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF EXISTS (
		SELECT 1 FROM entity_kind
		WHERE id = NEW.kind_id AND universe_id IS NOT NULL AND universe_id <> NEW.universe_id
	) THEN
		RAISE EXCEPTION 'entity: kind % belongs to another universe', NEW.kind_id;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.entity_kind_is_under(kind uuid, root_key text) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
	WITH RECURSIVE chain(id, parent_id, key) AS (
		SELECT id, parent_id, key FROM entity_kind WHERE id = kind
		UNION ALL
		SELECT k.id, k.parent_id, k.key FROM entity_kind k JOIN chain c ON k.id = c.parent_id
	)
	SELECT EXISTS (SELECT 1 FROM chain WHERE key = root_key)
$$;
--> statement-breakpoint
CREATE FUNCTION public.entity_kind_root_key(kind uuid) RETURNS text
    LANGUAGE sql STABLE
    AS $$
	WITH RECURSIVE chain(id, parent_id, key) AS (
		SELECT id, parent_id, key FROM entity_kind WHERE id = kind
		UNION ALL
		SELECT k.id, k.parent_id, k.key FROM entity_kind k JOIN chain c ON k.id = c.parent_id
	)
	SELECT key FROM chain WHERE parent_id IS NULL
$$;
--> statement-breakpoint
CREATE TRIGGER entity_kind_derive_key_trigger BEFORE INSERT ON public.entity_kind FOR EACH ROW EXECUTE FUNCTION public.entity_kind_derive_key();--> statement-breakpoint
CREATE TRIGGER entity_kind_scope_trigger BEFORE INSERT OR UPDATE ON public.entity_kind FOR EACH ROW EXECUTE FUNCTION public.entity_kind_scope();--> statement-breakpoint
CREATE TRIGGER entity_kind_label_owned_only_trigger BEFORE INSERT OR UPDATE ON public.entity_kind_label FOR EACH ROW EXECUTE FUNCTION public.entity_kind_label_owned_only();--> statement-breakpoint
INSERT INTO "entity_kind" ("id", "universe_id", "parent_id", "key", "label")
VALUES
	('00000000-0000-4000-8000-000000000101', NULL, NULL, 'character', 'Character'),
	('00000000-0000-4000-8000-000000000102', NULL, NULL, 'place', 'Place'),
	('00000000-0000-4000-8000-000000000103', NULL, NULL, 'faction', 'Faction'),
	('00000000-0000-4000-8000-000000000104', NULL, NULL, 'item', 'Item'),
	('00000000-0000-4000-8000-000000000105', NULL, NULL, 'event', 'Event'),
	('00000000-0000-4000-8000-000000000106', NULL, NULL, 'session', 'Session');--> statement-breakpoint
ALTER TABLE "entity" ADD COLUMN "kind_id" uuid;--> statement-breakpoint
UPDATE "entity" SET "kind_id" = "entity_kind"."id" FROM "entity_kind" WHERE "entity_kind"."universe_id" IS NULL AND "entity_kind"."key" = "entity"."type"::text;--> statement-breakpoint
ALTER TABLE "entity" ALTER COLUMN "kind_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "entity" ADD CONSTRAINT "entity_kind_id_entity_kind_id_fk" FOREIGN KEY ("kind_id") REFERENCES "public"."entity_kind"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entity_kind_id_idx" ON "entity" USING btree ("kind_id");--> statement-breakpoint
CREATE TRIGGER entity_kind_visible_trigger BEFORE INSERT OR UPDATE OF kind_id, universe_id ON public.entity FOR EACH ROW EXECUTE FUNCTION public.entity_kind_visible();--> statement-breakpoint
ALTER TABLE "entity" DROP COLUMN "type";--> statement-breakpoint
ALTER TABLE "relation_type" ALTER COLUMN "allowed_from" SET DATA TYPE text[] USING "allowed_from"::text[];--> statement-breakpoint
ALTER TABLE "relation_type" ALTER COLUMN "allowed_to" SET DATA TYPE text[] USING "allowed_to"::text[];--> statement-breakpoint
DROP TYPE "public"."entity_type";
