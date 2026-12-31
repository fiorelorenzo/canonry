/**
 * LOR-1273: what the map of links reads: the links the world has, those still waiting for the
 * GM, and what each line between two entries opens.
 */
import { and, asc, eq, inArray, isNotNull, max, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { proposal } from '../schema/proposal.js';
import { authoredOrigin } from '../schema/proposal-origin.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import type { ClaimSourceKind, ProposalTrigger } from '../schema/enums.js';
import { claimHoldsAtSql } from './claims.js';
import { derivationChains, type DerivationChain } from './derived-claims.js';
import { readClaimTiming } from './proposals.js';
import { readSentences, type ReadSentence } from './relations.js';

/** A predicate's key and the words it reads with, the locale's when the universe has them. */
export interface PredicateWords {
	key: string;
	label: string;
	inverseLabel: string;
	shipped: boolean;
}

export async function predicateWords(
	db: Db,
	predicateIds: readonly string[],
	locale?: string
): Promise<Map<string, PredicateWords>> {
	if (predicateIds.length === 0) return new Map();
	const rows = await db
		.select({
			id: relationType.id,
			key: relationType.key,
			label: relationType.label,
			inverseLabel: relationType.inverseLabel,
			universeId: relationType.universeId,
			translated: relationTypeLabel.label,
			translatedInverse: relationTypeLabel.inverseLabel
		})
		.from(relationType)
		.leftJoin(
			relationTypeLabel,
			and(
				eq(relationTypeLabel.relationTypeId, relationType.id),
				eq(relationTypeLabel.locale, locale ?? '')
			)
		)
		.where(inArray(relationType.id, [...new Set(predicateIds)]));
	return new Map(
		rows.map((row) => [
			row.id,
			{
				key: row.key,
				label: row.translated ?? row.label,
				inverseLabel: row.translatedInverse ?? row.inverseLabel ?? row.label,
				shipped: row.universeId === null
			}
		])
	);
}

/** A link between two entries that waits for the GM: a pending `relation` proposal whose ends
 * both exist. */
export interface ProposedLink {
	id: string;
	subjectEntityId: string;
	predicateId: string;
	objectEntityId: string;
	validFrom: number | null;
	validTo: number | null;
	/** A model wrote it, rather than a parser or the GM (RD3: only then is it amber). */
	byModel: boolean;
	trigger: ProposalTrigger;
	evidence: unknown;
}

export async function proposedLinks(db: Db, universeId: string): Promise<ProposedLink[]> {
	const rows = await db
		.select({
			id: proposal.id,
			subjectEntityId: proposal.targetEntityId,
			predicateId: proposal.relationTypeId,
			objectEntityId: proposal.relatedEntityId,
			patch: proposal.patch,
			origin: proposal.origin,
			modelId: proposal.modelId,
			trigger: proposal.trigger,
			evidence: proposal.evidence
		})
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.kind, 'relation'),
				eq(proposal.outcome, 'pending'),
				// A card that ends a tie (LOR-2172) offers no link.
				sql`${proposal.patch} ->> 'ends' is null`,
				isNotNull(proposal.targetEntityId),
				isNotNull(proposal.relationTypeId),
				isNotNull(proposal.relatedEntityId)
			)
		);
	return rows.map((row) => {
		const { validFrom, validTo } = readClaimTiming(row.patch);
		return {
			id: row.id,
			subjectEntityId: row.subjectEntityId!,
			predicateId: row.predicateId!,
			objectEntityId: row.objectEntityId!,
			validFrom,
			validTo,
			byModel: authoredOrigin(row.origin, row.modelId) !== 'gm',
			trigger: row.trigger,
			evidence: row.evidence
		};
	});
}

/** A claim between two entries, as it is stored: derived ones are kept up to date by every
 * writer of claims, so a map read costs no derivation. */
export interface StoredLink {
	id: string;
	subjectEntityId: string;
	predicateId: string;
	objectEntityId: string;
	sourceKind: ClaimSourceKind;
	validFrom: number | null;
	validTo: number | null;
	validLabel: string | null;
}

/** Every active claim between two entries of the universe, of every session; with `between`,
 * only those between these two, in either direction. */
export async function storedLinks(
	db: Db,
	universeId: string,
	between?: readonly [string, string]
): Promise<StoredLink[]> {
	const rows = await db
		.select({
			id: claim.id,
			subjectEntityId: claim.subjectEntityId,
			predicateId: claim.predicateId,
			objectEntityId: claim.objectEntityId,
			sourceKind: claim.sourceKind,
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			validLabel: claim.validLabel
		})
		.from(claim)
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				isNotNull(claim.objectEntityId),
				between &&
					or(
						and(eq(claim.subjectEntityId, between[0]), eq(claim.objectEntityId, between[1])),
						and(eq(claim.subjectEntityId, between[1]), eq(claim.objectEntityId, between[0]))
					)
			)
		)
		.orderBy(asc(claim.createdAt), asc(claim.id));
	return rows.map((row) => ({ ...row, objectEntityId: row.objectEntityId! }));
}

/** One claim between two entries with what it stands on (guardrail 3). */
export interface LinkClaim {
	claim: StoredLink;
	/** The sentence it was written from, when it has a span in an entry's text. */
	sentence: ReadSentence | null;
	/** What the accepted proposal behind it showed, when it came from one. */
	proposal: { trigger: ProposalTrigger; evidence: unknown } | null;
	/** For a derived claim, the claims it stands on in the order to read them, itself last. */
	chain: DerivationChain | null;
}

/** Every active claim between the two entries, with what each stands on. */
export async function claimsBetween(
	db: Db,
	universeId: string,
	a: string,
	b: string,
	locale?: string
): Promise<LinkClaim[]> {
	const between = await storedLinks(db, universeId, [a, b]);
	if (between.length === 0) return [];

	const [sources, chains] = await Promise.all([
		db
			.select({
				id: claim.id,
				revisionId: claim.sourceRevisionId,
				spanStart: claim.spanStart,
				spanEnd: claim.spanEnd,
				trigger: proposal.trigger,
				evidence: proposal.evidence
			})
			.from(claim)
			.leftJoin(proposal, eq(proposal.id, claim.proposalId))
			.where(
				inArray(
					claim.id,
					between.map((c) => c.id)
				)
			),
		derivationChains(
			db,
			between.filter((c) => c.sourceKind === 'derived').map((c) => c.id),
			locale
		)
	]);
	const sourceOf = new Map(sources.map((source) => [source.id, source]));
	const spanned = sources.flatMap((s) =>
		s.revisionId !== null && s.spanStart !== null && s.spanEnd !== null
			? [{ id: s.id, revisionId: s.revisionId, spanStart: s.spanStart, spanEnd: s.spanEnd }]
			: []
	);
	const sentences = spanned.length === 0 ? [] : await readSentences(db, spanned);
	const sentenceOf = new Map(spanned.map((s, index) => [s.id, sentences[index]!]));

	return between.map((c) => {
		const source = sourceOf.get(c.id);
		return {
			claim: c,
			sentence: sentenceOf.get(c.id) ?? null,
			proposal: source?.trigger ? { trigger: source.trigger, evidence: source.evidence } : null,
			chain: chains.get(c.id) ?? null
		};
	});
}

/** An entry of a world's small picture, with its links to the others of the picture. */
export interface StrongEntry {
	id: string;
	slug: string;
	name: string;
	/** The entry's kind key, the universe's own included. */
	kind: string;
	/** `read`: every claim that says it was read from a sentence. */
	links: Array<{ to: string; predicate: string; style: 'written' | 'derived'; read: boolean }>;
}

/**
 * The entries with the most links, at most `limit` of them, each with the links that join it to
 * another of them (LV1, the overview's map). It draws what the map of links draws on opening:
 * what holds at the latest session, one link however many claims say it. The counting and the
 * sort are the database's, so a large world sends the overview a handful of rows. Members only,
 * like the map of links: no revelation rule applies here.
 */
export async function strongestEntries(
	db: Db,
	universeId: string,
	limit: number,
	/** Draw the surroundings of these instead: them first, then who they are linked to. */
	around: readonly string[] = []
): Promise<StrongEntry[]> {
	const centres = [...around];
	const isCentre = sql`${entity.id} in ${centres}`;
	const near =
		centres.length > 0
			? sql`and (${isCentre}
				or ${entity.id} in (select b from linked where a in ${centres})
				or ${entity.id} in (select a from linked where b in ${centres}))`
			: sql``;
	// Only a session has an ordinal, so the highest one is the latest session's.
	const [latest] = await db
		.select({ session: max(entity.sessionOrdinal) })
		.from(entity)
		.where(eq(entity.universeId, universeId));
	const rows = await db.execute<StrongEntry & Record<string, unknown>>(sql`
		with linked as (
			select ${claim.subjectEntityId} as a, ${claim.objectEntityId} as b,
				case when ${claim.sourceKind} = 'derived' then 'derived' else 'written' end as style,
				bool_and(${claim.sourceKind} = 'reading') as read,
				${claim.predicateId} as predicate
			from ${claim}
			where ${claim.universeId} = ${universeId} and ${claim.status} = 'active'
				and ${claim.objectEntityId} is not null
				and ${claimHoldsAtSql(latest!.session)}
			group by a, b, predicate, style
		), degree as (
			select id, count(*) as links
			from (select a as id from linked union all select b from linked) ends
			group by id
		), strongest as (
			select ${entity.id} as id, ${entity.slug} as slug, ${entity.name} as name,
				${entityKind.key} as kind, coalesce(degree.links, 0) as links,
				${entity.updatedAt} as updated_at
			from ${entity}
			join ${entityKind} on ${entityKind.id} = ${entity.kindId}
			left join degree on degree.id = ${entity.id}
			where ${entity.universeId} = ${universeId} ${near}
			order by ${centres.length > 0 ? sql`${isCentre} desc,` : sql``} links desc, updated_at desc, id
			limit ${limit}
		)
		select s.id, s.slug, s.name, s.kind, coalesce((
			select json_agg(json_build_object('to', linked.b, 'predicate', linked.predicate,
				'style', linked.style, 'read', linked.read))
			from linked join strongest other on other.id = linked.b
			where linked.a = s.id
		), '[]') as links
		from strongest s
		order by ${centres.length > 0 ? sql`s.id in ${centres} desc,` : sql``}
			s.links desc, s.updated_at desc, s.id
	`);
	return [...rows];
}
