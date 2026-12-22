ALTER TABLE "user" ADD COLUMN "rail_choice" text;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_rail_choice_known" CHECK ("user"."rail_choice" in ('open', 'closed'));