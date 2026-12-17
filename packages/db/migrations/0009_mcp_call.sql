CREATE TYPE "public"."mcp_call_outcome" AS ENUM('in_flight', 'ok', 'tool_error', 'refused', 'error');--> statement-breakpoint
CREATE TABLE "mcp_call" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"client_id" text NOT NULL,
	"client_name" text,
	"universe_id" uuid,
	"tool" text NOT NULL,
	"outcome" "mcp_call_outcome" DEFAULT 'in_flight' NOT NULL,
	"error_code" text,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcp_call" ADD CONSTRAINT "mcp_call_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_call" ADD CONSTRAINT "mcp_call_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_call_connection_created_idx" ON "mcp_call" USING btree ("user_id","client_id","created_at");--> statement-breakpoint
CREATE INDEX "mcp_call_universe_created_idx" ON "mcp_call" USING btree ("universe_id","created_at");