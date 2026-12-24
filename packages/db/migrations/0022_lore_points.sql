-- LOR-1766: the vectors move from Qdrant into this database. The image carries `pgvector`
-- (pgvector/pgvector:pg18-trixie); creating the extension needs the superuser every stack connects as.
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "lore_point" (
	"id" uuid NOT NULL,
	"embedding_model" text NOT NULL,
	"universe_id" uuid NOT NULL,
	"data_source_id" uuid NOT NULL,
	"entity_id" uuid,
	"url" text NOT NULL,
	"point_kind" text NOT NULL,
	"entity_type" text,
	"language" text,
	"text" text NOT NULL,
	"breadcrumb" text NOT NULL,
	"page_title" text NOT NULL,
	"page_updated_at" timestamp with time zone NOT NULL,
	"indexed_at" timestamp with time zone NOT NULL,
	"section_summary" text NOT NULL,
	"questions" text[] NOT NULL,
	"excerpt_keywords" text[] NOT NULL,
	"embedding" halfvec NOT NULL,
	CONSTRAINT "lore_point_id_embedding_model_pk" PRIMARY KEY("id","embedding_model"),
	CONSTRAINT "lore_point_kind_check" CHECK ("lore_point"."point_kind" in ('body', 'entity'))
);
--> statement-breakpoint
CREATE TABLE "prompt_point" (
	"id" uuid PRIMARY KEY NOT NULL,
	"embedding_model" text NOT NULL,
	"universe_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"aspect_ratio" text,
	"media_asset_ids" uuid[] NOT NULL,
	"embedding" halfvec NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lore_point" ADD CONSTRAINT "lore_point_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lore_point" ADD CONSTRAINT "lore_point_data_source_id_data_source_id_fk" FOREIGN KEY ("data_source_id") REFERENCES "public"."data_source"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lore_point" ADD CONSTRAINT "lore_point_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_point" ADD CONSTRAINT "prompt_point_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lore_point_scope_idx" ON "lore_point" USING btree ("universe_id","embedding_model","data_source_id","url");--> statement-breakpoint
CREATE INDEX "lore_point_entity_idx" ON "lore_point" USING btree ("entity_id","embedding_model");--> statement-breakpoint
CREATE INDEX "lore_point_source_idx" ON "lore_point" USING btree ("data_source_id");--> statement-breakpoint
CREATE INDEX "prompt_point_scope_idx" ON "prompt_point" USING btree ("universe_id","embedding_model","kind");--> statement-breakpoint
-- A half-precision vector of 2560 is 5 KB: inline where the row fits a page, which a scan reads
-- without going to TOAST.
ALTER TABLE "lore_point" ALTER COLUMN "embedding" SET STORAGE MAIN;--> statement-breakpoint
ALTER TABLE "prompt_point" ALTER COLUMN "embedding" SET STORAGE MAIN;
