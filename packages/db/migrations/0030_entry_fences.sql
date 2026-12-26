CREATE INDEX "entity_kept_idx" ON "entity" USING btree ("universe_id") WHERE "entity"."visibility" = 'gm_only' or "entity"."body" like '%:::%';--> statement-breakpoint
CREATE INDEX "revision_entity_idx" ON "revision" USING btree ("entity_id");--> statement-breakpoint
CREATE INDEX "revision_fenced_idx" ON "revision" USING btree ("universe_id") WHERE "revision"."body" like '%:::%';