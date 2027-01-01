ALTER TABLE "media_asset" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "instruction" text;--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_parent_id_media_asset_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."media_asset"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_asset_parent_idx" ON "media_asset" USING btree ("parent_id");--> statement-breakpoint
ALTER TABLE "entity" DROP COLUMN "image_prompt_modifier";
--> statement-breakpoint
-- LOR-2271: the seven curated styles. A world on one of the four that stay follows its row;
-- a parchment sketch is ink and wash's nearest, a stained glass window has none, so a world on
-- it keeps its words as its own style until another is chosen.
UPDATE "universe" SET "image_style_id" = (SELECT "id" FROM "image_style" WHERE "slug" = 'ink-wash')
WHERE "image_style_id" = (SELECT "id" FROM "image_style" WHERE "slug" = 'parchment-sketch');
--> statement-breakpoint
INSERT INTO "image_style" ("universe_id", "name", "prompt_modifier")
SELECT "u"."id", "s"."name", "s"."prompt_modifier" FROM "universe" AS "u"
JOIN "image_style" AS "s" ON "s"."id" = "u"."image_style_id" AND "s"."slug" = 'stained-glass'
ON CONFLICT ("universe_id") DO UPDATE SET "name" = excluded."name", "prompt_modifier" = excluded."prompt_modifier";
--> statement-breakpoint
UPDATE "universe" AS "u" SET "image_style_id" = "own"."id" FROM "image_style" AS "own"
WHERE "own"."universe_id" = "u"."id"
	AND "u"."image_style_id" = (SELECT "id" FROM "image_style" WHERE "slug" = 'stained-glass');
--> statement-breakpoint
-- A style of one's own that no world uses is a form nobody can open any more.
DELETE FROM "image_style" AS "s" WHERE "s"."universe_id" IS NOT NULL
	AND NOT EXISTS (SELECT 1 FROM "universe" AS "u" WHERE "u"."image_style_id" = "s"."id");
--> statement-breakpoint
DELETE FROM "image_style" WHERE "slug" IN ('parchment-sketch', 'stained-glass');
--> statement-breakpoint
INSERT INTO "image_style" ("universe_id", "slug", "name", "description", "prompt_modifier", "example_path", "sort_order")
VALUES
	(NULL, 'ink-wash', 'Ink and watercolour', '', 'ink and watercolour illustration, loose expressive pen line, soft washes bleeding into warm cream paper, muted earth palette, no lettering, no signature, no watermark, no frame or border', '/style-examples/ink-wash/woman.webp', 1),
	(NULL, 'woodcut', 'Woodcut', '', 'black ink woodcut print on off-white paper, bold carved lines, parallel hatching for shade, no grey gradients, strictly monochrome, no lettering, no signature, no watermark, no frame or border', '/style-examples/woodcut/woman.webp', 2),
	(NULL, 'painterly-fantasy', 'Oil painting', '', 'classical fantasy oil painting, thick visible brushstrokes, warm chiaroscuro light, deep rich colour, canvas texture, no lettering, no signature, no watermark, no frame or border', '/style-examples/painterly-fantasy/woman.webp', 3),
	(NULL, 'graphic-novel', 'Graphic novel', '', 'graphic novel art, clean black outlines of even weight, flat cel colours with one hard shadow tone, ligne claire, no lettering, no signature, no watermark, no frame or border', '/style-examples/graphic-novel/woman.webp', 4),
	(NULL, 'cinematic-photo', 'Cinematic photograph', '', 'cinematic film photograph, natural skin and material texture, shallow depth of field, soft overcast light, muted colour grade, no lettering, no signature, no watermark, no frame or border', '/style-examples/cinematic-photo/woman.webp', 5),
	(NULL, 'storybook-gouache', 'Storybook gouache', '', 'flat opaque gouache picture-book illustration, simple rounded shapes, matte colour blocks, soft paper grain, bright friendly palette, no lettering, no signature, no watermark, no frame or border', '/style-examples/storybook-gouache/woman.webp', 6),
	(NULL, 'low-poly-diorama', 'Low-poly diorama', '', 'low-poly 3D diorama render, faceted geometric shapes, flat shading, soft studio light, miniature tabletop model, no lettering, no signature, no watermark, no frame or border', '/style-examples/low-poly-diorama/woman.webp', 7)
ON CONFLICT ("slug") DO UPDATE SET "name" = excluded."name", "description" = excluded."description",
	"prompt_modifier" = excluded."prompt_modifier", "example_path" = excluded."example_path", "sort_order" = excluded."sort_order";
--> statement-breakpoint
INSERT INTO "image_style_label" ("image_style_id", "locale", "name", "description")
SELECT "s"."id", 'it', "l"."name", '' FROM (VALUES
	('ink-wash', 'Inchiostro e acquerello'),
	('woodcut', 'Xilografia'),
	('painterly-fantasy', 'Pittura a olio'),
	('graphic-novel', 'Fumetto'),
	('cinematic-photo', 'Fotografia cinematografica'),
	('storybook-gouache', 'Tempera da libro illustrato'),
	('low-poly-diorama', 'Diorama low-poly')
) AS "l" ("slug", "name") JOIN "image_style" AS "s" ON "s"."slug" = "l"."slug"
ON CONFLICT ("image_style_id", "locale") DO UPDATE SET "name" = excluded."name", "description" = excluded."description", "updated_at" = now();
--> statement-breakpoint
-- LOR-2265: every picture and every retouch through the gateway with Muse Image 2, at one price.
UPDATE "image_model_config" SET "provider" = 'meta', "model_id" = 'meta/muse-image-2.0',
	"params" = jsonb_build_object('currency', 'USD', 'pricePerImage', 0.01,
		'aspectRatio', CASE WHEN "feature" = 'scene' THEN '16:9' ELSE '3:4' END,
		'fallback', jsonb_build_object('modelId', 'bytedance/seedream-5.5', 'pricePerImage', 0.04)),
	"updated_at" = now()
WHERE "feature" IN ('portrait', 'scene') AND "active";
--> statement-breakpoint
DELETE FROM "image_model_config" WHERE "feature" = 'variants';
--> statement-breakpoint
INSERT INTO "operation_price" ("operation", "label", "credits", "kind", "notes")
VALUES ('image.picture', 'Picture, new or retouched', 3.0000, 'generation',
	'One price for every picture and every retouch (1 January 2027, LOR-2265).')
ON CONFLICT ("operation") DO NOTHING;
--> statement-breakpoint
DELETE FROM "operation_price_change" WHERE "operation" IN ('image.portrait', 'image.scene', 'image.variants');
--> statement-breakpoint
DELETE FROM "operation_price" WHERE "operation" IN ('image.portrait', 'image.scene', 'image.variants');
