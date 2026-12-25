import {
	alias,
	and,
	asc,
	claimHoldsAtSql,
	derivationChains,
	entityRevealedExists,
	eq,
	latestRevealedSession,
	not,
	or,
	publiclyVisible,
	sql,
	type DerivationChain,
	type SQL,
	type SQLWrapper
} from '@canonry/db';
import {
	claim,
	entity,
	entityKind,
	relationType,
	relationTypeLabel,
	revealedClaim,
	revealedEntry,
	revision
} from '@canonry/db/schema';
import { isPlayerVisibleSpan, RELATION_TYPE_CATALOGUE, stripMentionSyntax } from '@canonry/lang';
import { audienceOf, type Audience, type ToolContext } from '../context.js';
import type { ClaimView, EntryRef, Evidence, Predicate } from '../schemas.js';

// The one reader of claims for the tools. It carries the audience rule (`../context.ts`,
// "GM-only") for claims and the evidence rule (guardrail 3): every claim comes back with the
// sentence it was read from, or with the plain fact that it has none.

// An alias is the same table under another name, so it is typed as the table: `alias()` types
// it by its new name, and the three entries of a claim would then be three unrelated types.
function entityAlias(name: string): typeof entity {
	return alias(entity, name) as unknown as typeof entity;
}
function kindAlias(name: string): typeof entityKind {
	return alias(entityKind, name) as unknown as typeof entityKind;
}

const subject = entityAlias('tool_subject');
const subjectKind = kindAlias('tool_subject_kind');
const object = entityAlias('tool_object');
const objectKind = kindAlias('tool_object_kind');
const sourceEntity = entityAlias('tool_source_entity');
const sourceEntityKind = kindAlias('tool_source_kind');

function copyAlias(name: string): typeof revealedEntry {
	return alias(revealedEntry, name) as unknown as typeof revealedEntry;
}
const subjectCopy = copyAlias('tool_subject_copy');
const objectCopy = copyAlias('tool_object_copy');
const sourceCopy = copyAlias('tool_source_copy');
// Named as the claim table is, so that a caller's conditions on `claim`'s ends
// (`claimTouches`, `ClaimQuery.where`) read the players' copy of a claim unchanged.
const playersClaim = alias(revealedClaim, 'claim') as unknown as typeof revealedClaim;

function refColumns(
	table: typeof entity,
	kindTable: typeof entityKind,
	audience: Audience
): {
	id: SQL<string | null>;
	slug: SQL<string | null>;
	name: SQL<string | null>;
	kind: SQL<string | null>;
	rootKind: SQL<string | null>;
	revealed: SQL<boolean | null>;
} {
	return {
		id: sql<string | null>`${table.id}`,
		slug: sql<string | null>`${table.slug}`,
		name: sql<string | null>`${table.name}`,
		kind: sql<string | null>`${kindTable.key}`,
		rootKind: sql<
			string | null
		>`case when ${table.id} is null then null else entity_kind_root_key(${table.kindId}) end`,
		revealed:
			audience === 'gm'
				? sql<boolean | null>`${table.id} is not null`
				: sql<
						boolean | null
					>`case when ${table.id} is null then null else ${entityRevealedExists(table.id)} end`
	};
}

interface RawRef {
	id: string | null;
	slug: string | null;
	name: string | null;
	kind: string | null;
	rootKind: string | null;
	revealed: boolean | null;
}

function toRef(raw: RawRef): EntryRef | null {
	if (raw.id === null || raw.slug === null || raw.name === null || raw.kind === null) return null;
	return {
		id: raw.id,
		slug: raw.slug,
		name: raw.name,
		// An undiscovered entry carries its shipped root kind only (players' wiki, E7).
		kind: raw.revealed ? raw.kind : (raw.rootKind ?? raw.kind)
	};
}

function predicateOf(row: PredicateRow, locale: ToolContext['locale']): Predicate {
	// A shipped predicate reads from the catalogue in the caller's locale, a universe's own
	// from its saved translation, and both fall back to the authored words (SPEC.md §17).
	const catalogue = row.universeId === null ? RELATION_TYPE_CATALOGUE[locale][row.key] : undefined;
	return {
		key: row.key,
		label: catalogue?.label ?? row.translatedLabel ?? row.label,
		inverseLabel: catalogue?.inverseLabel ?? row.translatedInverse ?? row.inverseLabel
	};
}

type PlayersClaimRow = Pick<
	RawClaimRow,
	| 'id'
	| 'objectLiteral'
	| 'sourceKind'
	| 'authorKind'
	| 'spanStart'
	| 'spanEnd'
	| 'sourceBody'
	| 'subject'
	| 'object'
	| 'source'
> & { predicate: Omit<PredicateRow, 'universeId'> & { shipped: boolean } };

/**
 * A non-GM's claims: the players' copies (LOR-1583), never the claim table, so an edit or a
 * retraction reaches them when the GM reveals again and not before. A claim is only copied once
 * it is revealed; here it also has to be on a page they can read.
 */
async function playersRows(
	ctx: ToolContext,
	where: SQL | undefined,
	currentSession: number | null,
	limit: number,
	offset: number
): Promise<RawClaimRow[]> {
	const ref = (
		table: typeof entity,
		copy: typeof revealedEntry,
		name: SQLWrapper,
		rootKind: SQLWrapper
	) => ({
		id: sql<string | null>`${table.id}`,
		slug: sql<string | null>`${table.slug}`,
		name: sql<
			string | null
		>`case when ${table.id} is null then null else coalesce(${copy.name}, ${name}) end`,
		kind: sql<
			string | null
		>`case when ${table.id} is null then null else coalesce(${copy.kindKey}, ${rootKind}) end`,
		rootKind: sql<string | null>`${rootKind}`,
		revealed: sql<
			boolean | null
		>`case when ${table.id} is null then null else ${entityRevealedExists(table.id)} end`
	});
	const shown = (copy: typeof revealedEntry, table: typeof entity) =>
		and(eq(copy.entityId, table.id), not(copy.secretsPending));
	const rows: PlayersClaimRow[] = await ctx.db
		.select({
			id: playersClaim.claimId,
			objectLiteral: playersClaim.value,
			sourceKind: playersClaim.sourceKind,
			authorKind: playersClaim.authorKind,
			spanStart: playersClaim.spanStart,
			spanEnd: playersClaim.spanEnd,
			sourceBody: playersClaim.sourceBody,
			predicate: {
				key: playersClaim.predicateKey,
				label: playersClaim.label,
				inverseLabel: playersClaim.inverseLabel,
				shipped: playersClaim.predicateShipped,
				translatedLabel: sql<
					string | null
				>`${playersClaim.translations} -> ${ctx.locale} ->> 'label'`,
				translatedInverse: sql<
					string | null
				>`${playersClaim.translations} -> ${ctx.locale} ->> 'inverseLabel'`
			},
			subject: ref(subject, subjectCopy, playersClaim.subjectName, playersClaim.subjectKind),
			object: ref(object, objectCopy, playersClaim.objectName, playersClaim.objectKind),
			source: ref(sourceEntity, sourceCopy, sourceCopy.name, sourceCopy.rootKindKey)
		})
		.from(playersClaim)
		.innerJoin(
			sql`lateral (select ${playersClaim.predicateKey} as key) as relation_type`,
			sql`true`
		)
		.innerJoin(subject, eq(subject.id, playersClaim.subjectEntityId))
		.leftJoin(object, eq(object.id, playersClaim.objectEntityId))
		.leftJoin(sourceEntity, eq(sourceEntity.id, playersClaim.sourceEntityId))
		.leftJoin(subjectCopy, shown(subjectCopy, subject))
		.leftJoin(objectCopy, shown(objectCopy, object))
		.leftJoin(sourceCopy, shown(sourceCopy, sourceEntity))
		.where(
			and(
				eq(playersClaim.universeId, ctx.universe.id),
				not(playersClaim.secretsPending),
				// LOR-1895: a link the GM keeps is not said to anyone at the table.
				not(playersClaim.kept),
				publiclyVisible(subject.visibility),
				sql`(${object.id} is null or ${publiclyVisible(object.visibility)})`,
				// Somebody on the page has to be discovered: a claim between two undiscovered
				// entries is on neither entry's page.
				sql`(${entityRevealedExists(subject.id)} or (${object.id} is not null and ${entityRevealedExists(object.id)}))`,
				// A claim about a value is a fact on the players' wiki only with the sentence it came
				// from (B16), and the entry holding the sentence has to be one they can read.
				sql`(${playersClaim.objectEntityId} is not null or ${playersClaim.sourceBody} is not null)`,
				sql`(${sourceEntity.id} is null or (${publiclyVisible(sourceEntity.visibility)} and ${entityRevealedExists(sourceEntity.id)} and ${sourceCopy.entityId} is not null))`,
				// The players' wiki leaves out a claim that has ended or not begun at the table's
				// current session (B23).
				currentSession === null
					? undefined
					: sql`((${playersClaim.validFrom} is null or ${playersClaim.validFrom} <= ${currentSession})
							and (${playersClaim.validTo} is null or ${playersClaim.validTo} >= ${currentSession}))`,
				where
			)
		)
		.orderBy(asc(playersClaim.revealedAt), asc(playersClaim.claimId))
		.limit(limit)
		.offset(offset);
	return rows.map(({ predicate: { shipped, ...predicate }, ...row }) => ({
		...row,
		predicate: { ...predicate, universeId: shipped ? null : ctx.universe.id },
		// Never told to a non-GM (B23): intervals, revision ids and proposals are the GM's.
		sourceRevisionId: null,
		proposalId: null,
		validFrom: null,
		validTo: null,
		validLabel: null
	}));
}

const BATCH = 200;

export interface ClaimQuery {
	/** Extra conditions on `claim`'s own columns. */
	where?: SQL | undefined;
	/** Only claims whose interval holds at this session ordinal. For the GM only: a non-GM's
	 * claims are always those holding at the players' current session. */
	holdsAt?: number | undefined;
	offset: number;
	limit: number;
}

export interface ClaimPage {
	claims: ClaimView[];
	hasMore: boolean;
}

/**
 * Active claims of the caller's universe in creation order, each with its evidence.
 *
 * For a `table` caller a claim whose evidence span touches a `:::secret` or `:::gmnote` fence in
 * its source body is dropped whole, as `publicEntityBySlug` does (#306): the fence parser is
 * `@canonry/lang`'s, the one definition of what a fence hides. That check cannot be SQL, so the
 * page is filled by reading batches until it has `offset + limit + 1` claims the caller may see.
 */
export async function collectClaims(ctx: ToolContext, query: ClaimQuery): Promise<ClaimPage> {
	const audience = audienceOf(ctx.caller);
	const currentSession =
		audience === 'table' ? await latestRevealedSession(ctx.db, ctx.universe.id) : null;
	const where = and(
		eq(claim.universeId, ctx.universe.id),
		eq(claim.status, 'active'),
		query.holdsAt !== undefined ? claimHoldsAtSql(query.holdsAt) : undefined,
		query.where
	);
	// A GM's claims need no post-filter, so the database pages them; a table caller's are read
	// from the start and the offset is applied to what survived the fence check.
	const target = audience === 'gm' ? query.limit + 1 : query.offset + query.limit + 1;
	const batchSize = audience === 'gm' ? target : BATCH;
	let rawOffset = audience === 'gm' ? query.offset : 0;
	const seen: ClaimView[] = [];

	for (;;) {
		const rows =
			audience === 'table'
				? await playersRows(ctx, query.where, currentSession, batchSize, rawOffset)
				: ((await ctx.db
						.select({
							id: claim.id,
							objectLiteral: claim.objectLiteral,
							sourceKind: claim.sourceKind,
							authorKind: claim.authorKind,
							sourceRevisionId: claim.sourceRevisionId,
							spanStart: claim.spanStart,
							spanEnd: claim.spanEnd,
							proposalId: claim.proposalId,
							validFrom: claim.validFrom,
							validTo: claim.validTo,
							validLabel: claim.validLabel,
							predicate: {
								key: relationType.key,
								label: relationType.label,
								inverseLabel: relationType.inverseLabel,
								universeId: relationType.universeId,
								translatedLabel: relationTypeLabel.label,
								translatedInverse: relationTypeLabel.inverseLabel
							},
							subject: refColumns(subject, subjectKind, audience),
							object: refColumns(object, objectKind, audience),
							sourceBody: revision.body,
							source: refColumns(sourceEntity, sourceEntityKind, audience)
						})
						.from(claim)
						.innerJoin(relationType, eq(relationType.id, claim.predicateId))
						.leftJoin(
							relationTypeLabel,
							and(
								eq(relationTypeLabel.relationTypeId, relationType.id),
								eq(relationTypeLabel.locale, ctx.locale)
							)
						)
						.innerJoin(subject, eq(subject.id, claim.subjectEntityId))
						.innerJoin(subjectKind, eq(subjectKind.id, subject.kindId))
						.leftJoin(object, eq(object.id, claim.objectEntityId))
						.leftJoin(objectKind, eq(objectKind.id, object.kindId))
						.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
						.leftJoin(sourceEntity, eq(sourceEntity.id, revision.entityId))
						.leftJoin(sourceEntityKind, eq(sourceEntityKind.id, sourceEntity.kindId))
						.where(where)
						.orderBy(asc(claim.createdAt), asc(claim.id))
						.limit(batchSize)
						.offset(rawOffset)) as RawClaimRow[]);

		// A chain names the entries it passes through, so it is the GM's alone; a table caller
		// never meets a derived claim (nothing derived is ever revealed) and is given none.
		const derivedIds: string[] = [];
		if (audience === 'gm') {
			for (const row of rows) {
				if (row.sourceKind === 'derived') derivedIds.push(row.id);
			}
		}
		const chains = await derivationChains(ctx.db, derivedIds, ctx.locale);
		for (const row of rows) {
			const view = toView(row, audience, ctx.locale, chains.get(row.id) ?? null);
			if (view) seen.push(view);
		}
		rawOffset += rows.length;
		if (rows.length < batchSize || seen.length >= target) break;
	}

	const visible = audience === 'gm' ? seen : seen.slice(query.offset);
	return { claims: visible.slice(0, query.limit), hasMore: visible.length > query.limit };
}

interface PredicateRow {
	key: string;
	label: string;
	inverseLabel: string;
	universeId: string | null;
	translatedLabel: string | null;
	translatedInverse: string | null;
}

/** One joined row of the query in `collectClaims`. */
interface RawClaimRow {
	id: string;
	objectLiteral: { value: string | number | boolean; lang?: string } | null;
	sourceKind: Evidence['sourceKind'];
	authorKind: Evidence['authorKind'];
	sourceRevisionId: string | null;
	spanStart: number | null;
	spanEnd: number | null;
	proposalId: string | null;
	validFrom: number | null;
	validTo: number | null;
	validLabel: string | null;
	predicate: PredicateRow;
	subject: RawRef;
	object: RawRef;
	sourceBody: string | null;
	source: RawRef;
}

function toView(
	row: RawClaimRow,
	audience: Audience,
	locale: ToolContext['locale'],
	chain: DerivationChain | null
): ClaimView | null {
	const subjectRef = toRef(row.subject);
	if (!subjectRef) return null;
	const objectRef = toRef(row.object);

	let excerpt: string | null = null;
	let span: Evidence['span'] = null;
	let quoted = false;
	if (row.spanStart !== null && row.spanEnd !== null && row.sourceBody !== null) {
		// Guardrail 6 and #306: a span that touches a fence is withheld with the claim.
		if (audience === 'table' && !isPlayerVisibleSpan(row.sourceBody, row.spanStart, row.spanEnd)) {
			return null;
		}
		quoted = true;
		// The sentence and its offsets are the GM's: players are never sent the sentence a claim was
		// read from, which the GM may have left out of what they read (LOR-1601).
		if (audience === 'gm') {
			span = { start: row.spanStart, end: row.spanEnd };
			excerpt = stripMentionSyntax(row.sourceBody.slice(row.spanStart, row.spanEnd));
		}
	}
	const sourceRef = quoted ? toRef(row.source) : null;

	return {
		id: row.id,
		subject: subjectRef,
		predicate: predicateOf(row.predicate, locale),
		// Never told to a non-GM (B23): an end the GM has not said at the table is a timeline the
		// revelation rules did not release.
		validFrom: audience === 'gm' ? row.validFrom : null,
		validTo: audience === 'gm' ? row.validTo : null,
		validLabel: audience === 'gm' ? row.validLabel : null,
		object: objectRef
			? { kind: 'entry', entry: objectRef }
			: {
					kind: 'literal',
					value: row.objectLiteral?.value ?? '',
					lang: row.objectLiteral?.lang ?? null
				},
		evidence: {
			sourceKind: row.sourceKind,
			authorKind: row.authorKind,
			entry: sourceRef,
			revisionId: excerpt !== null ? row.sourceRevisionId : null,
			span,
			excerpt,
			proposalId: row.proposalId
		},
		derived: row.sourceKind === 'derived',
		chain:
			chain?.map((step) => ({
				claimId: step.claimId,
				rule: step.rule,
				sourceKind: step.sourceKind,
				subject: step.subject,
				// Worded as `predicateOf` words a claim's own predicate: a shipped one from the catalogue
				// in the caller's locale, a universe's own as it was written or translated.
				predicate: {
					key: step.predicate.key,
					label:
						(step.predicate.shipped
							? RELATION_TYPE_CATALOGUE[locale][step.predicate.key]?.label
							: undefined) ?? step.predicate.label,
					inverseLabel:
						(step.predicate.shipped
							? RELATION_TYPE_CATALOGUE[locale][step.predicate.key]?.inverseLabel
							: undefined) ?? step.predicate.inverseLabel
				},
				object: step.object,
				validFrom: step.validFrom,
				validTo: step.validTo,
				premiseIds: step.premiseIds
			})) ?? null
	};
}

/** Condition: the claim has the entry at the given end(s). */
export function claimTouches(entryId: string, direction: 'out' | 'in' | 'both'): SQL {
	const asSubject = eq(claim.subjectEntityId, entryId);
	const asObject = eq(claim.objectEntityId, entryId);
	if (direction === 'out') return asSubject;
	if (direction === 'in') return asObject;
	return or(asSubject, asObject)!;
}
