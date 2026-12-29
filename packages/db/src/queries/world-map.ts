/**
 * LOR-1273: what the map of links reads: the links the world has, those still waiting for the
 * GM, and what each line between two entries opens.
 */
import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { proposal } from '../schema/proposal.js';
import { authoredOrigin } from '../schema/proposal-origin.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import type { ClaimSourceKind, ProposalTrigger } from '../schema/enums.js';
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
