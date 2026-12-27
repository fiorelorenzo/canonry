CREATE TABLE "rules_page" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"universe_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"origin" text NOT NULL,
	"source_system" text,
	"external_id" text,
	"import_hash" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rules_page_title_present" CHECK (length(btrim("rules_page"."title")) > 0),
	CONSTRAINT "rules_page_origin_known" CHECK ("rules_page"."origin" in ('gm', 'import'))
);
--> statement-breakpoint
ALTER TABLE "rules_page" ADD CONSTRAINT "rules_page_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rules_page_universe_idx" ON "rules_page" USING btree ("universe_id","title");--> statement-breakpoint
CREATE UNIQUE INDEX "rules_page_source_key" ON "rules_page" USING btree ("universe_id","source_system","external_id");