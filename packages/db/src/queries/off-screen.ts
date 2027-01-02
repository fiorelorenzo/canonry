/**
 * LOR-1795, LOR-1796: what stays off a screen the players can see (the table, and an entry opened
 * from it). Words from a `:::secret` or `:::gmnote` block are not shown there, a GM-only entry is
 * named and says nothing, and a link the GM keeps, or has not yet answered for, is not said.
 */
import { and, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import {
	secretSpans,
	splitSecretBlocks,
	stripMentionSyntax,
	stripSecretsForPlayers,
	visibleSpans
} from '@canonry/lang';
import type { Db } from '../client.js';
import { claim, claimPremise } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { proposal } from '../schema/proposal.js';
import { revision } from '../schema/revision.js';
import { entitySourceRef } from '../schema/source.js';
import { keptLinkIds } from './link-marks.js';

/** What these queries ask of a connection, so that a transaction can ask them too. */
type Reading = Pick<Db, 'select' | 'execute'>;

/** The ids as one parameter, however many there are. */
export const uuidArray = (ids: Iterable<string>): SQL => sql`${sql.param([...ids])}::uuid[]`;

/** An entry whose words are not all for the screen: GM-only, or with a fence in its text. Written
 * as `entity_kept_idx` is, so the planner answers it from the index without reading a body. */
const keepsSomething = (): SQL =>
	sql`(${entity.visibility} = 'gm_only' or ${entity.body} like '%:::%')`;

/** A text that may hold a sentence written as a secret (LOR-2288): the parser says which, so
 * this only has to miss none. */
const saysSecret = (body: SQL | typeof entity.body | typeof revision.body): SQL =>
	sql`${body} ~* 'segret[oi]|secret|solo[[:space:]]+(per[[:space:]]+)?(il[[:space:]]+)?[gd]m|[gd]m[[:space:]-](only|note)|not[ae][[:space:]]+(del|per[[:space:]]+il)[[:space:]]+[gd]m'`;

/**
 * Claims read from a sentence: kept off when the sentence is inside a fence, or has been fenced
 * off since, or stands in a GM-only entry. Each text is fetched and parsed once.
 */
async function readClaimsOff(db: Reading, universeId: string): Promise<string[]> {
	const readFrom = and(
		eq(claim.universeId, universeId),
		eq(claim.status, 'active'),
		isNotNull(claim.sourceRevisionId)
	);
	const texts = await db
		.select({
			id: revision.id,
			visibility: entity.visibility,
			body: entity.body,
			read: revision.body
		})
		.from(revision)
		.innerJoin(entity, eq(entity.id, revision.entityId))
		.where(
			and(
				// The revisions with a fence, and those of an entry that keeps something now: each
				// side answered by its index.
				sql`${revision.id} = any(array(
					select ${revision.id} from ${revision}
					where ${revision.universeId} = ${universeId} and ${revision.body} like '%:::%'
					union
					select ${revision.id} from ${entity}
					join ${revision} on ${revision.entityId} = ${entity.id}
					where ${entity.universeId} = ${universeId} and ${keepsSomething()}
					union
					select ${revision.id} from ${revision}
					join ${entity} on ${entity.id} = ${revision.entityId}
					where ${revision.universeId} = ${universeId}
						and exists (select 1 from ${claim} where ${claim.sourceRevisionId} = ${revision.id})
						and (${saysSecret(revision.body)} or ${saysSecret(entity.body)})
				))`,
				sql`exists (select 1 from ${claim} where ${claim.sourceRevisionId} = ${revision.id} and ${claim.status} = 'active')`
			)
		);
	if (texts.length === 0) return [];
	const shown = new Map(
		texts.map((text) => [
			text.id,
			text.visibility === 'gm_only' ? () => false : visibleSpans(text.read, text.body)
		])
	);
	const claims = await db
		.select({
			id: claim.id,
			revisionId: claim.sourceRevisionId,
			start: claim.spanStart,
			end: claim.spanEnd
		})
		.from(claim)
		.where(readFrom);
	return claims
		.filter((row) => shown.get(row.revisionId!)?.(row.start!, row.end!) === false)
		.map((row) => row.id);
}

/** Text as two quotes of it are compared: no mention brackets, one space, one case. */
const comparable = (text: string): string =>
	stripMentionSyntax(text).replace(/\s+/g, ' ').trim().toLowerCase();

interface Cited {
	quote: string;
	/** The entry the quote names, where the evidence names one. */
	entityId: string | null;
}

/** The sentences a proposal's evidence quotes (`StoredEvidence` of `@canonry/tools`, and the
 * candidates of `@canonry/copilot`). */
function quotesOf(evidence: unknown): Cited[] {
	if (!Array.isArray(evidence)) return [];
	return evidence.flatMap((item: unknown) => {
		if (typeof item !== 'object' || item === null) return [];
		const { quote, sourceSentence, entityId } = item as Record<string, unknown>;
		const said = typeof quote === 'string' ? quote : sourceSentence;
		if (typeof said !== 'string' || comparable(said) === '') return [];
		return [{ quote: comparable(said), entityId: typeof entityId === 'string' ? entityId : null }];
	});
}

/** The file an import's evidence read, which is all it keeps: the words are not stored. */
function documentOf(evidence: unknown): string | null {
	if (typeof evidence !== 'object' || evidence === null || !('sourceRef' in evidence)) return null;
	const ref = evidence.sourceRef;
	if (typeof ref !== 'object' || ref === null || !('path' in ref)) return null;
	// The key `entity_source_ref.external_id` holds: the export's own id for the file where it
	// has one, else its path.
	if ('externalId' in ref && typeof ref.externalId === 'string') return ref.externalId;
	return typeof ref.path === 'string' ? ref.path : null;
}

interface Text {
	gmOnly: boolean;
	whole: string;
	open: string;
}

/**
 * Claims with no sentence of their own: the ones the GM accepted from a proposal or an import,
 * and the ones nobody read from anywhere. The proposal's evidence judges what it can: a quote
 * keeps a claim off when it stands only inside a fence or in a GM-only entry; an import keeps no
 * quote, so its claim is off when the entry it is about, or one made from the same file, keeps
 * something. A claim made before "Only you" existed (`gm_only` null) that nothing judges is
 * unanswered: nobody has said whether it is secret, and it stays off too (LOR-1895).
 */
async function unsourcedClaims(
	db: Reading,
	universeId: string,
	/** Judge these claims alone, from the entries they name. */
	only?: readonly string[]
): Promise<{ off: string[]; unanswered: string[] }> {
	const off: string[] = [];
	const unanswered: string[] = [];
	const claims = await db
		.select({
			id: claim.id,
			subject: claim.subjectEntityId,
			object: claim.objectEntityId,
			gmOnly: claim.gmOnly,
			evidence: proposal.evidence
		})
		.from(claim)
		.leftJoin(proposal, eq(proposal.id, claim.proposalId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				isNull(claim.sourceRevisionId),
				ne(claim.sourceKind, 'derived'),
				only ? sql`${claim.id} = any(${uuidArray(only)})` : undefined,
				// An answered claim with no evidence is nothing to judge.
				or(isNull(claim.gmOnly), isNotNull(claim.proposalId))
			)
		);
	if (claims.length === 0) return { off, unanswered };

	const judged = claims.map((row) => ({
		...row,
		file: documentOf(row.evidence),
		quotes: quotesOf(row.evidence)
	}));
	// The entries these claims name: where an unanswered one's quotes may stand openly and, when
	// only some claims are asked about, all that is read.
	const asked = judged.flatMap((row) =>
		only || (row.gmOnly === null && row.quotes.length > 0)
			? [
					row.subject,
					...(row.object ? [row.object] : []),
					...row.quotes.flatMap(({ entityId }) => (entityId ? [entityId] : []))
				]
			: []
	);
	const named = sql`${entity.id} = any(${uuidArray(new Set(asked))})`;
	const paths = judged.flatMap((row) => (row.file === null ? [] : [row.file]));
	const [entries, files] = await Promise.all([
		db
			.select({ id: entity.id, visibility: entity.visibility, body: entity.body })
			.from(entity)
			.where(
				and(
					eq(entity.universeId, universeId),
					only ? named : or(keepsSomething(), saysSecret(entity.body), named)
				)
			),
		paths.length === 0
			? []
			: db
					.select({ path: entitySourceRef.externalId })
					.from(entitySourceRef)
					.innerJoin(entity, eq(entity.id, entitySourceRef.entityId))
					.where(
						and(
							eq(entitySourceRef.universeId, universeId),
							only ? inArray(entitySourceRef.externalId, paths) : undefined,
							or(keepsSomething(), saysSecret(entity.body))
						)
					)
	]);
	const texts = new Map<string, Text>();
	const kept = new Map<string, Text>();
	for (const entry of entries) {
		const gmOnly = entry.visibility === 'gm_only';
		const holds = entry.body.includes(':::') || secretSpans(entry.body).length > 0;
		const whole = comparable(entry.body);
		const text = {
			gmOnly,
			whole,
			open: gmOnly ? '' : holds ? comparable(stripSecretsForPlayers(entry.body)) : whole
		};
		texts.set(entry.id, text);
		if (gmOnly || holds) kept.set(entry.id, text);
	}
	const keptFiles = new Set(files.map((file) => file.path));

	const hidden = ({ quote, entityId }: Cited): boolean => {
		if (entityId !== null) {
			const named = kept.get(entityId);
			// The entry it names keeps nothing, so the sentence was read in the open.
			if (!named) return false;
			if (named.gmOnly) return true;
			if (named.whole.includes(quote)) return !named.open.includes(quote);
		}
		const all = [...kept.values()];
		return (
			all.some((text) => text.whole.includes(quote)) &&
			!all.some((text) => text.open.includes(quote))
		);
	};

	for (const row of judged) {
		if (row.file !== null) {
			if (keptFiles.has(row.file) || kept.has(row.subject)) off.push(row.id);
			continue;
		}
		if (row.quotes.some(hidden)) {
			off.push(row.id);
			continue;
		}
		if (row.gmOnly !== null) continue;
		// Nobody has answered, so only a quote seen standing openly answers for them.
		const seen = ({ quote, entityId }: Cited): boolean =>
			[entityId, row.subject, row.object].some(
				(id) => id !== null && texts.get(id)?.open.includes(quote)
			);
		if (row.quotes.length === 0 || !row.quotes.every(seen)) unanswered.push(row.id);
	}
	return { off, unanswered };
}

/** The claims made before "Only you" existed that nothing judges (LOR-1895): of the world, or
 * of `only` these, reading no more than they name. */
export async function unansweredClaimIds(
	db: Db,
	universeId: string,
	only?: readonly string[]
): Promise<Set<string>> {
	if (only?.length === 0) return new Set();
	return new Set((await unsourcedClaims(db, universeId, only)).unanswered);
}

/**
 * The active claims whose words stay off a screen players can see: a link the GM keeps, one read
 * from, or accepted on the strength of, a kept sentence, one nobody has answered for, and any a
 * rule derived from those.
 */
export async function offScreenClaimIds(db: Reading, universeId: string): Promise<Set<string>> {
	const [read, unsourced, marked] = await Promise.all([
		readClaimsOff(db, universeId),
		unsourcedClaims(db, universeId),
		keptLinkIds(db, universeId)
	]);
	const off = [...read, ...unsourced.off, ...unsourced.unanswered, ...marked];
	if (off.length === 0) return new Set();
	const all = await db.execute<{ id: string }>(sql`
		with recursive off(id) as (
			select unnest(${uuidArray(off)})
			union
			select p.claim_id from ${claimPremise} p join off on p.premise_id = off.id
		)
		select id from off
	`);
	return new Set(all.map((row) => row.id));
}

export interface OffScreenEntries {
	/** GM-only: named on the screen with its mark, and nothing else. */
	onlyYou: Set<string>;
	/** Text written about these may repeat what is kept: GM-only, a fence in the body, or a
	 * claim about them that is kept off. */
	held: Set<string>;
}

export async function offScreenEntries(
	db: Db,
	entityIds: readonly string[],
	claimsOff: ReadonlySet<string>
): Promise<OffScreenEntries> {
	const onlyYou = new Set<string>();
	const held = new Set<string>();
	if (entityIds.length === 0) return { onlyYou, held };

	const [entries, claims] = await Promise.all([
		db
			.select({ id: entity.id, visibility: entity.visibility, body: entity.body })
			.from(entity)
			.where(inArray(entity.id, [...entityIds])),
		claimsOff.size === 0
			? []
			: db
					.select({ subject: claim.subjectEntityId, object: claim.objectEntityId })
					.from(claim)
					.where(sql`${claim.id} = any(${uuidArray(claimsOff)})`)
	]);
	for (const row of entries) {
		if (row.visibility === 'gm_only') {
			onlyYou.add(row.id);
			held.add(row.id);
		} else if (splitSecretBlocks(row.body).some((segment) => segment.kind !== 'body')) {
			held.add(row.id);
		}
	}
	for (const { subject, object } of claims) {
		held.add(subject);
		if (object !== null) held.add(object);
	}
	return { onlyYou, held };
}
