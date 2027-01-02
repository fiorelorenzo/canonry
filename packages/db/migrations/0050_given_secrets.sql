CREATE TABLE "given_secret" (
	"entity_id" uuid NOT NULL,
	"key" text NOT NULL,
	"text" text NOT NULL,
	"nth" integer NOT NULL,
	"taken" boolean DEFAULT false NOT NULL,
	CONSTRAINT "given_secret_entity_id_key_pk" PRIMARY KEY("entity_id","key")
);
--> statement-breakpoint
ALTER TABLE "given_secret" ADD CONSTRAINT "given_secret_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE cascade ON UPDATE no action;