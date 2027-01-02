-- LOR-2290: a picture is drawn by the row's model or not at all. The second model cannot be asked
-- to keep nothing, so the rows stop naming it.
UPDATE "image_model_config" SET "params" = "params" - 'fallback', "updated_at" = now()
WHERE "params" ? 'fallback';
