/**
 * The one card a surface asks for by proposal id: a change (with the sentence behind it where a
 * save made it), a flag, or a name no entry goes by. Universe-scoped: a proposal of another
 * universe reads as absent.
 */
import { importRationaleOf } from '@canonry/copilot';
import { and, eq, inArray, sameAsOptions, type Db } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import type { FlagView } from '#lib/components/audit/flag-view.js';
import type { Locale } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { flagById, flagView } from '#lib/server/auditFlags.ts';
import {
	sentenceForProposal,
	type NewName,
	type ReviewSentence
} from '#lib/server/entry-review.ts';
import { mapPicture, type MapPicture } from '#lib/server/map-picture.ts';
import {
	enrichCandidates,
	getProposal,
	hasDraftedPatch,
	resolveCandidates,
	type DiffCandidate
} from '#lib/server/proposals.ts';

/** How many entries the map beside a card draws. */
const AROUND_ENTRIES = 10;

export type DecisionCardData = (
	| {
			type: 'change';
			candidate: DiffCandidate;
			sentence: ReviewSentence | null;
			/** The slug of each entry the evidence quotes, by its id, to open it from the card. */
			sources?: Record<string, string>;
	  }
	| { type: 'flag'; flag: FlagView; outcome: string }
	| { type: 'name'; name: NewName; entryName: string | null; outcome: string }
) & {
	/** What the queue draws beside the card; only asked for there (LV6). */
	around?: CardSurroundings;
};

export interface CardSurroundings extends MapPicture {
	/** The link the proposal is about, by the ids of its ends and its predicate; null when it
	 * is about none. `ends`: it takes the link away instead of adding it (LOR-2172). */
	proposed: { from: string; to: string; predicate: string; ends: boolean } | null;
}

async function surroundings(
	db: Db,
	universeId: string,
	ids: ReadonlyArray<string | null>,
	proposed: CardSurroundings['proposed']
): Promise<CardSurroundings | undefined> {
	const around = ids.filter((id): id is string => id !== null);
	if (around.length === 0) return undefined;
	const picture = await mapPicture(db, universeId, AROUND_ENTRIES, around);
	return { ...picture, proposed };
}

/** The slugs of the entries quoted as sources, so each can be opened. */
async function sourceSlugs(
	db: Db,
	universeId: string,
	ids: ReadonlyArray<string>
): Promise<Record<string, string>> {
	if (ids.length === 0) return {};
	const rows = await db
		.select({ id: entity.id, slug: entity.slug })
		.from(entity)
		.where(and(eq(entity.universeId, universeId), inArray(entity.id, [...new Set(ids)])));
	return Object.fromEntries(rows.map((row) => [row.id, row.slug]));
}

export async function decisionCard(
	db: Db,
	universeId: string,
	proposalId: string,
	locale: Locale,
	options: { around?: boolean } = {}
): Promise<DecisionCardData | null> {
	const row = await getProposal(db, universeId, proposalId);
	if (!row) return null;

	if (row.kind === 'flag') {
		const flag = await flagById(db, universeId, proposalId);
		if (!flag) return null;
		const view = flagView(flag, locale);
		return {
			type: 'flag',
			flag: view,
			outcome: row.outcome,
			...(options.around
				? {
						around: await surroundings(
							db,
							universeId,
							view.entries.map((entry) => entry.id),
							null
						)
					}
				: {})
		};
	}

	// LOR-1594: a name a reading found has no drafted text; its card is the sentence.
	if (
		row.kind === 'draft_entity' &&
		row.trigger === 'save' &&
		!row.planId &&
		!hasDraftedPatch(row.patch)
	) {
		const patch = row.patch as { name: string; type: string };
		const [first] = row.evidence as { quote: string; entityId: string }[];
		const [source] = first
			? await db.select({ name: entity.name }).from(entity).where(eq(entity.id, first.entityId))
			: [];
		return {
			type: 'name',
			name: {
				id: row.id,
				name: patch.name,
				kind: patch.type,
				quote: stripMentionSyntax(first?.quote ?? '')
			},
			entryName: source?.name ?? null,
			outcome: row.outcome,
			...(options.around && first
				? { around: await surroundings(db, universeId, [first.entityId], null) }
				: {})
		};
	}

	// LOR-2002: the question "is this the same as X?", with what each of the two says. The
	// card's reason counts what is offered now, not what the import first had in mind.
	const offered = await sameAsOptions(db, row);
	const evidence = row.evidence as { reason?: { code?: string } } | null;
	const asked =
		row.outcome === 'pending' && evidence?.reason?.code === 'ambiguous'
			? {
					...row,
					evidence: {
						...evidence,
						ambiguousCandidateIds: offered.map((option) => option.id),
						...(offered.length > 0
							? { reason: { code: 'ambiguous', count: offered.length } }
							: { reason: { code: 'extracted' }, similarity: null })
					}
				}
			: row;
	const rationale = importRationaleOf(asked.evidence, locale) ?? row.rationale;
	const [candidate] = enrichCandidates(await resolveCandidates(db, [{ ...asked, rationale }]));
	const sameAs = offered.map(({ id, name, text, path }) => ({
		id,
		name,
		path,
		excerpt: stripMentionSyntax(text).slice(0, 280)
	}));
	const sentence = await sentenceForProposal(db, proposalId);
	// A link type's card shows the evidence of each link that waits on it.
	const quoted = [
		candidate!.evidenceViews,
		...(candidate!.relationVocab?.relations.map((relation) => relation.evidenceViews) ?? [])
	]
		.flat()
		.flatMap((view) =>
			view.reason.kind === 'entryQuote' && view.reason.entityId ? [view.reason.entityId] : []
		);
	const proposed =
		row.kind === 'relation' && row.targetEntityId && row.relatedEntityId && row.relationTypeId
			? {
					from: row.targetEntityId,
					to: row.relatedEntityId,
					predicate: row.relationTypeId,
					ends: candidate!.endsTie
				}
			: null;
	return {
		type: 'change',
		candidate: { ...candidate!, sameAs },
		sentence,
		sources: await sourceSlugs(db, universeId, [
			...quoted,
			...(sentence?.entryId ? [sentence.entryId] : [])
		]),
		...(options.around
			? {
					around: await surroundings(
						db,
						universeId,
						[row.targetEntityId, row.relatedEntityId],
						proposed
					)
				}
			: {})
	};
}
