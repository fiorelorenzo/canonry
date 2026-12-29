ALTER TABLE "user_billing" ADD COLUMN "subscription_ceiling" numeric(12, 4);--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "stripe_customer_id" text;--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "stripe_subscription_id" text;--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "subscription_status" text;--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "subscription_period_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "subscription_cancel_at_period_end" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_billing" ADD COLUMN "subscription_plan" text;--> statement-breakpoint
ALTER TABLE "user_billing" ADD CONSTRAINT "user_billing_stripe_customer_id_unique" UNIQUE("stripe_customer_id");