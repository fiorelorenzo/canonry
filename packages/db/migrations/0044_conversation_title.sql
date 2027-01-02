CREATE TABLE "conversation_title" (
	"conversation_id" uuid NOT NULL,
	"universe_id" uuid NOT NULL,
	"kept_by" text NOT NULL,
	"title" text NOT NULL,
	CONSTRAINT "conversation_title_universe_id_kept_by_conversation_id_pk" PRIMARY KEY("universe_id","kept_by","conversation_id"),
	CONSTRAINT "conversation_title_present" CHECK (length(btrim("conversation_title"."title")) > 0)
);
--> statement-breakpoint
ALTER TABLE "conversation_title" ADD CONSTRAINT "conversation_title_universe_id_universe_id_fk" FOREIGN KEY ("universe_id") REFERENCES "public"."universe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_title" ADD CONSTRAINT "conversation_title_kept_by_user_id_fk" FOREIGN KEY ("kept_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;