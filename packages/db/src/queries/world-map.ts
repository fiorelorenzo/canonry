/**
 * LOR-1273: what the map of links reads beyond the world itself (`claimsHoldingAt`): the links
 * still waiting for the GM, and what each line between two entries opens.
 */
import { chainOrder, type ChainNode } from '@canonry/canon';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { proposal } from '../schema/proposal.js';
import { authoredOrigin } from '../schema/proposal-origin.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import type { ProposalTrigger } from '../schema/enums.js';
import { claimsHoldingAt, type WorldClaim } from './claims.js';
import type { DerivationChain, DerivationStep } from './derived-claims.js';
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

/** One claim between two entries with what it stands on (guardrail 3). */
export interface LinkClaim {
	claim: WorldClaim;
	/** The sentence it was written from, when it has a span in an entry's text. */
	sentence: ReadSentence | null;
	/** What the accepted proposal behind it showed, when it came from one. */
	proposal: { trigger: ProposalTrigger; evidence: unknown } | null;
	/** For a derived claim, the claims it stands on in the order to read them, itself last. */
	chain: DerivationChain | null;
}

/** Every active claim between the two entries, in either direction and of every session. */
export async function claimsBetween(
	db: Db,
	universeId: string,
	a: string,
	b: string,
	locale?: string
): Promise<LinkClaim[]> {
	const world = await claimsHoldingAt(db, universeId, null);
	const between = world.filter(
		(c) =>
			(c.subjectEntityId === a && c.objectEntityId === b) ||
			(c.subjectEntityId === b && c.objectEntityId === a)
	);
	if (between.length === 0) return [];

	const stated = between.filter((c) => c.derivation === null).map((c) => c.id);
	const sources =
		stated.length === 0
			? []
			: await db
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
					.where(inArray(claim.id, stated));
	const sourceOf = new Map(sources.map((source) => [source.id, source]));
	const spanned = sources.flatMap((s) =>
		s.revisionId !== null && s.spanStart !== null && s.spanEnd !== null
			? [{ id: s.id, revisionId: s.revisionId, spanStart: s.spanStart, spanEnd: s.spanEnd }]
			: []
	);
	const sentences = spanned.length === 0 ? [] : await readSentences(db, spanned);
	const sentenceOf = new Map(spanned.map((s, index) => [s.id, sentences[index]!]));
	const chains = await chainsFor(
		db,
		world,
		between.filter((c) => c.derivation !== null),
		locale
	);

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

/** The chain of each derived claim of a world worked out on the read, which is not stored. */
async function chainsFor(
	db: Db,
	world: readonly WorldClaim[],
	derived: readonly WorldClaim[],
	locale: string | undefined
): Promise<Map<string, DerivationChain>> {
	if (derived.length === 0) return new Map();
	const byId = new Map(world.map((c) => [c.id, c]));
	const nodes = new Map<string, ChainNode>(
		world.map((c) => [
			c.id,
			{ id: c.id, rule: c.derivation?.rule ?? null, premiseIds: c.derivation?.premiseIds ?? [] }
		])
	);
	const orders = new Map(derived.map((c) => [c.id, chainOrder(c.id, nodes)]));
	const steps = [...new Set([...orders.values()].flat())].map((id) => byId.get(id)!);
	const [words, entries] = await Promise.all([
		predicateWords(
			db,
			steps.map((c) => c.predicateId),
			locale
		),
		db
			.select({ id: entity.id, name: entity.name, slug: entity.slug })
			.from(entity)
			.where(
				inArray(entity.id, [
					...new Set(steps.flatMap((c) => [c.subjectEntityId, c.objectEntityId!]))
				])
			)
	]);
	const entryOf = new Map(entries.map((row) => [row.id, row]));
	const step = (id: string): DerivationStep => {
		const c = byId.get(id)!;
		return {
			claimId: c.id,
			rule: c.derivation?.rule ?? null,
			sourceKind: c.sourceKind,
			subject: entryOf.get(c.subjectEntityId)!,
			predicate: words.get(c.predicateId)!,
			object: entryOf.get(c.objectEntityId!)!,
			validFrom: c.validFrom,
			validTo: c.validTo,
			premiseIds: c.derivation?.premiseIds ?? []
		};
	};
	return new Map([...orders].map(([id, order]) => [id, order.map(step)]));
}
