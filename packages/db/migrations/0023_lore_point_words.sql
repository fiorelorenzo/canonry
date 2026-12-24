-- LOR-1260: the words of each point beside its vector. The column is generated, so the rows
-- already there get it here, without embedding anything again. It is stored in the row
-- (`STORAGE MAIN`, which drizzle-kit does not know): out of line, every match cost four more
-- pages. `btree_gin` (shipped with Postgres) lets the index start at the universe.
CREATE EXTENSION IF NOT EXISTS btree_gin;--> statement-breakpoint
ALTER TABLE "lore_point" ADD COLUMN "fts" "tsvector" STORAGE MAIN GENERATED ALWAYS AS (to_tsvector(case "language" when 'en' then 'english'::regconfig when 'it' then 'italian'::regconfig else 'simple'::regconfig end, "page_title" || ' ' || "breadcrumb" || ' ' || "text")) STORED NOT NULL;--> statement-breakpoint
CREATE INDEX "lore_point_words_idx" ON "lore_point" USING gin ("universe_id","embedding_model","fts");