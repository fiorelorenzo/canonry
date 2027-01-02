/**
 * The one card a surface asks for by proposal id: a change (with the sentence behind it where a
 * save made it), a flag, or a name no entry goes by. Universe-scoped: a proposal of another
 * universe reads as absent.
 */
import { importRationaleOf } from '@canonry/copilot';
import {
	draftIdeas,
	ideaOffers,
	and,
	entityKindIndexForUniverse,
	eq,
	inArray,
	mediaAssetsByIds,
	readCardPictures,
	readEntityCreatePatch,
	readEntityUpdatePatch,
	readMentionPatch,
	sameAsOptions,
	type Db,
	type ProposalRow
} from '@canonry/db';
import { priceShown, providerFor } from '#lib/server/own-key.ts';
import { entity, proposal } from '@canonry/db/schema';
import type { FlagView } from '#lib/components/audit/flag-view.js';
import type { Locale } from '#lib/i18n/index.ts';
import { plainWords } from '@canonry/lang';
import { flagById, flagView } from '#lib/server/auditFlags.ts';
import {
	sentenceForProposal,
	type NewName,
	type ReviewSentence
} from '#lib/server/entry-review.ts';
import { entryLinks, type EntryLink } from '#lib/server/entry-links.ts';
import {
	awaitsDraft,
	clashesOf,
	enrichCandidates,
	getProposal,
	hasDraftedPatch,
	resolveCandidates,
	type DiffCandidate
} from '#lib/server/proposals.ts';

/** What the GM can rewrite on a card before accepting it: a new entry's name, kind and text, or
 * the text an update would leave. */
export interface EditableText {
	name?: string;
	type?: string;
	body: string;
	/** The card these words start from. */
	version?: number;
	/** What the card came to say while the GM was writing. */
	newer?: string;
}

export interface CardPictures {
	items: { id: string; name: string; gmOnly: boolean }[];
	/** The entry has a cover already, which none of these replaces. */
	hasCover: boolean;
}

/** The card's pictures no entry holds yet, and whether the entry it changes has a cover. */
async function cardPictures(db: Db, row: ProposalRow): Promise<CardPictures | undefined> {
	const listed = readCardPictures(row.patch);
	if (row.outcome !== 'pending' || listed.length === 0) return;
	const assets = new Map(
		(
			await mediaAssetsByIds(
				db,
				listed.map((one) => one.assetId)
			)
		)
			.filter((asset) => asset.universeId === row.universeId && asset.entityId === null)
			.map((asset) => [asset.id, asset])
	);
	const items = listed.flatMap(({ assetId, path }) => {
		const asset = assets.get(assetId);
		return asset
			? [{ id: assetId, name: path.slice(path.lastIndexOf('/') + 1), gmOnly: asset.gmOnly }]
			: [];
	});
	if (items.length === 0) return;
	const [target] = row.targetEntityId
		? await db
				.select({ cover: entity.coverAssetId })
				.from(entity)
				.where(eq(entity.id, row.targetEntityId))
		: [];
	return { items, hasCover: Boolean(target?.cover) };
}

/** One of several changes to an entry that wait, decided by its own tick on the entry's card. */
export interface EntryChange {
	candidate: DiffCandidate;
	sentence: ReviewSentence | null;
	editable?: EditableText;
	pictures?: CardPictures;
	/** The changes listed before this one that it cannot go with. */
	clashes: string[];
}

export type DecisionCardData =
	| {
			type: 'change';
			candidate: DiffCandidate;
			sentence: ReviewSentence | null;
			/** The slug of each entry the evidence quotes, by its id, to open it from the card. */
			sources?: Record<string, string>;
			/** The links a new entry brings with it, each decided on its own row. */
			links?: EntryLink[];
			editable?: EditableText;
			/** What the entry an update changes says now. */
			entryText?: string;
			/** The pictures an accept would attach (LOR-2259). */
			pictures?: CardPictures;
			/** Every drafted change to this entry that waits, when there are several. */
			changes?: EntryChange[];
	  }
	| { type: 'flag'; flag: FlagView; outcome: string }
	| { type: 'name'; name: NewName; entryName: string | null; outcome: string };

function editableOf(row: ProposalRow, candidate: DiffCandidate): EditableText | undefined {
	if (row.outcome !== 'pending' || candidate.mention || !hasDraftedPatch(row.patch)) return;
	if (row.kind === 'create' || row.kind === 'draft_entity') {
		const { name, type, body } = readEntityCreatePatch(row.patch);
		return { name, type, body, version: candidate.version };
	}
	if (row.kind !== 'update') return;
	const { after } = readEntityUpdatePatch(row.patch);
	return after === undefined ? undefined : { body: after, version: candidate.version };
}

/** The drafted changes that wait on the entry `row` changes, oldest first, when it is one of
 * several. */
async function entryChanges(db: Db, row: ProposalRow, locale: Locale): Promise<EntryChange[]> {
	if (row.kind !== 'update' || row.outcome !== 'pending' || !row.targetEntityId) return [];
	const waiting = (
		await db
			.select()
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, row.universeId),
					eq(proposal.targetEntityId, row.targetEntityId),
					eq(proposal.kind, 'update'),
					eq(proposal.outcome, 'pending')
				)
			)
			.orderBy(proposal.createdAt, proposal.rank, proposal.id)
	).filter((one) => !awaitsDraft(one) && !readMentionPatch(one.patch));
	if (waiting.length < 2 || !waiting.some((one) => one.id === row.id)) return [];
	const resolved = await resolveCandidates(
		db,
		waiting.map((one) => ({
			...one,
			rationale: importRationaleOf(one.evidence, locale) ?? one.rationale
		}))
	);
	const clashes = clashesOf(resolved);
	return Promise.all(
		enrichCandidates(resolved).map(async (candidate, at) => {
			const editable = editableOf(waiting[at]!, candidate);
			const pictures = await cardPictures(db, waiting[at]!);
			return {
				candidate,
				sentence: await sentenceForProposal(db, candidate.id),
				clashes: clashes[at]!,
				...(editable ? { editable } : {}),
				...(pictures ? { pictures } : {})
			};
		})
	);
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

/** Puts on a card what one of its offers costs whoever reads it. */
export async function priceOffers(
	db: Db,
	userId: string,
	card: DecisionCardData | null
): Promise<DecisionCardData | null> {
	if (card?.type === 'change' && card.candidate.offers) {
		const provider = await providerFor(db, 'premium');
		card.candidate.ideaCredits = await priceShown(db, userId, 'propagate.diff', provider);
	}
	return card;
}

export async function decisionCard(
	db: Db,
	universeId: string,
	proposalId: string,
	locale: Locale
): Promise<DecisionCardData | null> {
	const row = await getProposal(db, universeId, proposalId);
	if (!row) return null;

	if (row.kind === 'flag') {
		const flag = await flagById(db, universeId, proposalId);
		if (!flag) return null;
		return { type: 'flag', flag: flagView(flag, locale), outcome: row.outcome };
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
				quote: plainWords(first?.quote ?? '')
			},
			entryName: source?.name ?? null,
			outcome: row.outcome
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
	const resolved = await resolveCandidates(db, [{ ...asked, rationale }]);
	const [candidate] = enrichCandidates(resolved);
	const entryText =
		row.kind === 'update' && row.outcome === 'pending'
			? resolved[0]!.targetEntity?.body
			: undefined;
	const links =
		(row.kind === 'create' || row.kind === 'draft_entity') && row.outcome === 'pending'
			? await entryLinks(db, universeId, row.id, locale)
			: [];
	const editable = editableOf(row, candidate!);
	const pictures = await cardPictures(db, row);
	const sameAs = offered.map(({ id, name, text, path }) => ({
		id,
		name,
		path,
		excerpt: plainWords(text).slice(0, 280)
	}));
	const sentence = await sentenceForProposal(db, proposalId);
	const changes = await entryChanges(db, row, locale);
	// A link type's card shows the evidence of each link that waits on it.
	const quoted = [
		candidate!.evidenceViews,
		...(candidate!.relationVocab?.relations.map((relation) => relation.evidenceViews) ?? []),
		...changes.map((change) => change.candidate.evidenceViews)
	]
		.flat()
		.flatMap((view) =>
			view.reason.kind === 'entryQuote' && view.reason.entityId ? [view.reason.entityId] : []
		);
	return {
		type: 'change',
		candidate: {
			...candidate!,
			sameAs,
			// A draft the Loremaster wrote from what the world says; one it made up offers no more.
			...(row.kind === 'draft_entity' &&
			row.origin === 'loremaster' &&
			row.trigger === 'ask' &&
			row.outcome === 'pending' &&
			!(row.patch as { invented?: boolean } | null)?.invented
				? {
						ideas: draftIdeas(row.patch),
						// A kind of the world's own is played as the shipped kind it is listed under.
						offers: ideaOffers(
							(await entityKindIndexForUniverse(db, universeId)).rootKey(
								candidate!.targetType ?? ''
							) ?? ''
						)
					}
				: {})
		},
		sentence,
		sources: await sourceSlugs(db, universeId, [
			...quoted,
			...links.flatMap((link) =>
				link.evidence.flatMap((view) =>
					view.reason.kind === 'entryQuote' && view.reason.entityId ? [view.reason.entityId] : []
				)
			),
			...(sentence?.entryId ? [sentence.entryId] : []),
			...changes.flatMap((change) => change.sentence?.entryId ?? [])
		]),
		...(links.length > 0 ? { links } : {}),
		...(editable ? { editable } : {}),
		...(pictures ? { pictures } : {}),
		...(entryText ? { entryText } : {}),
		...(changes.length > 0 ? { changes } : {})
	};
}
