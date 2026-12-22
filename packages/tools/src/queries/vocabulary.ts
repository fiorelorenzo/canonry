import {
	and,
	desc,
	entityKindsForUniverse,
	entityRevealedExists,
	eq,
	isNull,
	or,
	publiclyVisible,
	sql
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_KEYS,
	claim,
	entity,
	entityKind,
	relationType,
	revealedEntry
} from '@canonry/db/schema';
import { audienceOf, type ToolContext } from '../context.js';
import { collectClaims } from './claims.js';
import { ToolError } from '../tool.js';

// The kinds and predicates a caller may name in an input. A key the caller cannot name is an
// `invalid_input` that lists the ones it can, so a model that guessed one ("tavern" for "place")
// is told what to say instead of getting an empty answer it would read as "there are none".
//
// For a non-GM the list is only what the players can already see: the shipped keys plus those of
// a discovered entry's kind or of a predicate of a claim they can see. A GM's own custom kind or
// predicate name can say something about the plot, and it is not theirs to read before then.

const PAGE = 200;

export async function validKindKeys(ctx: ToolContext): Promise<string[]> {
	if (audienceOf(ctx.caller) === 'gm') {
		return (await entityKindsForUniverse(ctx.db, ctx.universe.id)).map((row) => row.key).sort();
	}
	const rows = await ctx.db
		.selectDistinct({ key: revealedEntry.kindKey })
		.from(entity)
		.innerJoin(revealedEntry, eq(revealedEntry.entityId, entity.id))
		.where(
			and(
				eq(entity.universeId, ctx.universe.id),
				publiclyVisible(entity.visibility),
				entityRevealedExists(entity.id)
			)
		);
	return [...new Set([...SHIPPED_ENTITY_KIND_KEYS, ...rows.map((row) => row.key)])].sort();
}

export async function validPredicateKeys(ctx: ToolContext): Promise<string[]> {
	const own = or(isNull(relationType.universeId), eq(relationType.universeId, ctx.universe.id));
	if (audienceOf(ctx.caller) === 'gm') {
		const rows = await ctx.db.select({ key: relationType.key }).from(relationType).where(own);
		return [...new Set(rows.map((row) => row.key))].sort();
	}
	const shipped = await ctx.db
		.select({ key: relationType.key })
		.from(relationType)
		.where(isNull(relationType.universeId));
	// A custom predicate is nameable only if the caller can see a claim of it: read through the
	// same reader that applies every rule a non-GM's claims obey (revealed, not GM-only, evidence
	// outside a fence, holding now), not through a count of revealed claims that would list a key
	// whose only claim is hidden.
	const keys = new Set(shipped.map((row) => row.key));
	for (let offset = 0; ; offset += PAGE) {
		const page = await collectClaims(ctx, { offset, limit: PAGE });
		for (const view of page.claims) keys.add(view.predicate.key);
		if (!page.hasMore) break;
	}
	return [...keys].sort();
}

function unknown(what: string, given: string, valid: readonly string[]): ToolError {
	return new ToolError(
		'invalid_input',
		`Unknown ${what} "${given}". Valid ${what} keys: ${valid.join(', ')}.`,
		{ reason: 'kind' }
	);
}

export async function requireKnownKind(ctx: ToolContext, key: string): Promise<void> {
	const valid = await validKindKeys(ctx);
	if (!valid.includes(key)) throw unknown('kind', key, valid);
}

export async function requireKnownPredicates(
	ctx: ToolContext,
	keys: readonly string[]
): Promise<void> {
	const valid = await validPredicateKeys(ctx);
	for (const key of keys) if (!valid.includes(key)) throw unknown('predicate', key, valid);
}

/** The predicate a caller named, as claims are checked against it: the universe's own row of that
 * key when it has one, otherwise the shipped one (a fork wins, as at accept). */
export async function findPredicate(ctx: ToolContext, key: string) {
	const [row] = await ctx.db
		.select({
			id: relationType.id,
			key: relationType.key,
			universeId: relationType.universeId,
			objectKind: relationType.objectKind,
			valueType: relationType.valueType,
			allowedFrom: relationType.allowedFrom,
			allowedTo: relationType.allowedTo
		})
		.from(relationType)
		.where(
			and(
				eq(relationType.key, key),
				or(isNull(relationType.universeId), eq(relationType.universeId, ctx.universe.id))
			)
		)
		// A universe's own row sorts first: `universe_id` is null for the shipped one.
		.orderBy(desc(sql`${relationType.universeId} is not null`))
		.limit(1);
	return row;
}
