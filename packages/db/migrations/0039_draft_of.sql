ALTER TABLE "media_asset" ADD COLUMN "draft_of" uuid;--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_draft_of_entity_id_fk" FOREIGN KEY ("draft_of") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_asset_draft_idx" ON "media_asset" USING btree ("draft_of");