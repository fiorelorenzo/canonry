CREATE TABLE "table_action" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"universe_id" uuid NOT NULL,
	"evening_id" uuid NOT NULL,
	"action" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "table_action" ADD CONSTRAINT "table_action_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_action" ADD CONSTRAINT "table_action_evening_id_session_context_id_fk" FOREIGN KEY ("evening_id") REFERENCES "public"."session_context"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "table_action_evening_idx" ON "table_action" USING btree ("universe_id","evening_id","seq");