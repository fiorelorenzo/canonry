-- LOR-1895: claims made before the question existed stay NULL ("nobody has said"), so the default
-- is set after the column exists: a DEFAULT in ADD COLUMN would answer them all.
ALTER TABLE "claim" ADD COLUMN "gm_only" boolean;--> statement-breakpoint
ALTER TABLE "claim" ALTER COLUMN "gm_only" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "revealed_claim" ADD COLUMN "kept" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "claim_gm_only_idx" ON "claim" USING btree ("universe_id") WHERE "claim"."gm_only";
