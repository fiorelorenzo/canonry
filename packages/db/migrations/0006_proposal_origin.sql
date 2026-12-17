ALTER TYPE "public"."proposal_kind" ADD VALUE 'value_claim';--> statement-breakpoint
ALTER TYPE "public"."proposal_trigger" ADD VALUE 'tool';--> statement-breakpoint
ALTER TABLE "proposal" ADD COLUMN "origin" text DEFAULT 'loremaster' NOT NULL;--> statement-breakpoint
UPDATE "proposal" SET "origin" = 'import' WHERE "trigger"::text = 'import';--> statement-breakpoint
UPDATE "proposal" SET "origin" = 'gm' WHERE "trigger"::text = 'manual';--> statement-breakpoint
ALTER TABLE "proposal" ADD CONSTRAINT "proposal_origin_shape" CHECK ("proposal"."origin" in ('loremaster', 'import', 'session', 'gm') or ("proposal"."origin" like 'mcp:%' and char_length("proposal"."origin") between 5 and 104 and "proposal"."origin" !~ '[[:cntrl:]\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]' and substring("proposal"."origin" from 5) = btrim(substring("proposal"."origin" from 5))));