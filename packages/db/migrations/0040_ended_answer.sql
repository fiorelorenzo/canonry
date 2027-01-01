CREATE TABLE "ended_answer" (
	"entity_id" uuid NOT NULL,
	"ended_entity_id" uuid NOT NULL,
	"value" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ended_answer_entity_id_ended_entity_id_value_pk" PRIMARY KEY("entity_id","ended_entity_id","value")
);
--> statement-breakpoint
ALTER TABLE "ended_answer" ADD CONSTRAINT "ended_answer_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ended_answer" ADD CONSTRAINT "ended_answer_ended_entity_id_entity_id_fk" FOREIGN KEY ("ended_entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ended_answer" ADD CONSTRAINT "ended_answer_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;