/**
 * LOR-1795: what stays off a screen the players can see (the table). Words from a `:::secret`
 * or `:::gmnote` block are not shown there at all, and a GM-only entry is named and says
 * nothing.
 */
import { and, eq, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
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

/** The ids as one parameter, however many there are. */
export const uuidArray = (ids: Iterable<string>): SQL => sql`${sql.param([...ids])}::uuid[]`;

/** An entry whose words are not all for the screen: GM-only, or with a fence in its text. */
const keepsSomething = (): SQL =>
	or(eq(entity.visibility, 'gm_only'), sql`${entity.body} like '%:::%'`)!;

/**
 * Claims read from a sentence: kept off when the sentence is inside a fence, or has been fenced
 * off since, or stands in a GM-only entry. Each text is fetched and parsed once.
 */
async function readClaimsOff(db: Db, universeId: string): Promise<string[]> {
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
				eq(revision.universeId, universeId),
				or(keepsSomething(), sql`${revision.body} like '%:::%'`),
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
	return typeof ref.path === 'string' ? ref.path : null;
}

/**
 * Claims the GM accepted from a proposal or an import, which carry no sentence of their own, so
 * the proposal's evidence judges them. A quote keeps a claim off when it stands only inside a
 * fence or in a GM-only entry. An import keeps no quote: its claim is off when the entry it is
 * about, or one made from the same file, keeps something.
 */
async function acceptedClaimsOff(db: Db, universeId: string): Promise<string[]> {
	const claims = await db
		.select({ id: claim.id, subject: claim.subjectEntityId, evidence: proposal.evidence })
		.from(claim)
		.innerJoin(proposal, eq(proposal.id, claim.proposalId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				isNull(claim.sourceRevisionId)
			)
		);
	if (claims.length === 0) return [];

	const [entries, files] = await Promise.all([
		db
			.select({ id: entity.id, visibility: entity.visibility, body: entity.body })
			.from(entity)
			.where(and(eq(entity.universeId, universeId), keepsSomething())),
		db
			.select({ path: entitySourceRef.externalId })
			.from(entitySourceRef)
			.innerJoin(entity, eq(entity.id, entitySourceRef.entityId))
			.where(and(eq(entitySourceRef.universeId, universeId), keepsSomething()))
	]);
	if (entries.length === 0) return [];
	const kept = new Map(
		entries.map((entry) => [
			entry.id,
			{
				gmOnly: entry.visibility === 'gm_only',
				whole: comparable(entry.body),
				open: entry.visibility === 'gm_only' ? '' : comparable(stripSecretsForPlayers(entry.body))
			}
		])
	);
	const keptFiles = new Set(files.map((file) => file.path));
	const texts = [...kept.values()];

	const hidden = ({ quote, entityId }: Cited): boolean => {
		if (entityId !== null) {
			const named = kept.get(entityId);
			// The entry it names keeps nothing, so the sentence was read in the open.
			if (!named) return false;
			if (named.gmOnly) return true;
			if (named.whole.includes(quote)) return !named.open.includes(quote);
		}
		return (
			texts.some((text) => text.whole.includes(quote)) &&
			!texts.some((text) => text.open.includes(quote))
		);
	};

	return claims
		.filter((row) => {
			const file = documentOf(row.evidence);
			if (file !== null) return keptFiles.has(file) || kept.has(row.subject);
			return quotesOf(row.evidence).some(hidden);
		})
		.map((row) => row.id);
}

/**
 * The active claims whose words stay off: read from, or accepted on the strength of, a sentence
 * that is kept (`readClaimsOff`, `acceptedClaimsOff`), or derived by a rule from such a claim. A
 * claim with no sentence to judge, as one typed by hand, stays.
 */
export async function offScreenClaimIds(db: Db, universeId: string): Promise<Set<string>> {
	const [read, accepted] = await Promise.all([
		readClaimsOff(db, universeId),
		acceptedClaimsOff(db, universeId)
	]);
	const off = [...read, ...accepted];
	if (off.length === 0) return new Set();
	const all = await db.execute<{ id: string }>(sql`
		with recursive off(id) as (
			select unnest(${uuidArray(off)})
			union
			select ${claimPremise.claimId} from ${claimPremise} join off on ${claimPremise.premiseId} = off.id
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
