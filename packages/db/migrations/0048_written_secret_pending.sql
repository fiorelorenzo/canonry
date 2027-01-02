-- LOR-2288: a sentence written as a secret counts as a block does for a write that withdraws
-- nothing itself. The three patterns take more than the parser does, never less: the word before a
-- colon, the word in capitals, and the word alone on a line after any marks. A page held back for
-- nothing is shown again by the next save.
DROP TRIGGER "entity_body_secrets_pending" ON "entity";--> statement-breakpoint
CREATE TRIGGER "entity_body_secrets_pending" AFTER UPDATE OF "body" ON "entity" FOR EACH ROW
	WHEN (OLD."body" IS DISTINCT FROM NEW."body" AND (
		NEW."body" ~ ':::(secret|gmnote)'
		OR NEW."body" ~* '(segret[oi]|secrets?|solo[[:blank:]]+(per[[:blank:]]+(il[[:blank:]]+)?)?[gd]m|[gd]m[[:blank:]-](only|notes?)|not[ae][[:blank:]]+(del|per[[:blank:]]+il)[[:blank:]]+[gd]m)[*_]*[[:blank:]]*:'
		OR NEW."body" ~ '(SEGRET[OI]|SECRETS?|SOLO[[:blank:]]+(PER[[:blank:]]+(IL[[:blank:]]+)?)?[GD]M|[GD]M[[:blank:]-](ONLY|NOTES?)|NOT[AE][[:blank:]]+(DEL|PER[[:blank:]]+IL)[[:blank:]]+[GD]M)'
		OR NEW."body" ~* '(^|\n)[[:blank:]>#*_+0-9.)-]*(segret[oi]|secrets?|solo[[:blank:]]+(per[[:blank:]]+(il[[:blank:]]+)?)?[gd]m|[gd]m[[:blank:]-](only|notes?)|not[ae][[:blank:]]+(del|per[[:blank:]]+il)[[:blank:]]+[gd]m)[*_]*[[:space:]#]*(\n|$)'
	))
	EXECUTE FUNCTION revealed_secrets_pending();
