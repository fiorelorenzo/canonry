/**
 * The links a waiting new entry brings with it (LOR-2258): the ones that name it at one end,
 * and the ones still waiting on a new or wider link type. Each is decided on its own, from a row
 * of the entry's card.
 */
import {
	and,
	eq,
	inArray,
	pendingLinkRows,
	type Db,
	type RelationTypeVocabPatch
} from '@canonry/db';
import { proposal } from '@canonry/db/schema';
import type { EvidenceCaveat, EvidenceView } from '#lib/components/proposals/evidence.js';
import { stripMentionSyntax } from '@canonry/lang';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { characteristicFlags } from '#lib/predicates.ts';
import { enrichCandidates, resolveCandidates } from '#lib/server/proposals.ts';

/**
 * The sentence of `quote` that names both ends of a link. On a page titled after one end, the
 * sentence that names the other does; else there is none to quote, and the link is in doubt.
 */
export function sentenceNaming(
	quote: string,
	ends: readonly [string, string],
	path: string | null = null
): string | null {
	const sentences = stripMentionSyntax(quote)
		.replace(/^#{1,6}[ \t].*$/gm, '')
		.split(/(?<=[.!?…])\s+|\n+/)
		.map((sentence) => sentence.trim())
		.filter(Boolean);
	const names = (sentence: string, end: string) =>
		sentence.toLowerCase().includes(end.toLowerCase());
	const both = sentences.find((sentence) => ends.every((end) => names(sentence, end)));
	if (both) return both;
	const page = path
		?.slice(path.lastIndexOf('/') + 1)
		.replace(/\.[a-z0-9]{1,8}$/i, '')
		.toLowerCase();
	const subject = ends.findIndex((end) => end.toLowerCase() === page);
	if (subject < 0) return null;
	return sentences.find((sentence) => names(sentence, ends[1 - subject]!)) ?? null;
}

/** The views of a link's evidence with its sentence, where the import kept its words. */
function quoting(views: EvidenceView[], evidence: unknown, ends: [string, string]): EvidenceView[] {
	const { quote, sourceRef } =
		(evidence as { quote?: unknown; sourceRef?: { path?: string } } | null) ?? {};
	const [first, ...rest] = views;
	if (!first || first.quote !== null || typeof quote !== 'string') return views;
	return [{ ...first, quote: sentenceNaming(quote, ends, sourceRef?.path ?? null) }, ...rest];
}

export interface EntryLink {
	/** Unique on the card: a link type's question holds several links. */
	key: string;
	/** The proposal a choice accepts first: the link, or its type's question. */
	id: string;
	/** What is asked besides the link: a type that does not exist yet, or one to widen or reuse. */
	type: 'new' | 'widen' | 'reuse' | null;
	from: string;
	label: string;
	to: string;
	/** The ends by the proposal or entry they name, to find the link an accepted type queues. */
	fromEnd: string | null;
	toEnd: string | null;
	/** The other entry the link waits for; null once it can be added with this one. */
	waitingFor: string | null;
	version: number;
	/** What a new or widened type brings: read backwards, what it joins, what it is. */
	inverse: string | null;
	kinds: { from: string[]; to: string[] } | null;
	traits: string[];
	/** Why whoever proposed it says so. */
	rationale: string;
	/** This entry is the subject, and the other end's kind. */
	isFrom: boolean;
	otherKind: string | null;
	evidence: EvidenceView[];
	caveat: EvidenceCaveat | null;
}

export async function entryLinks(
	db: Db,
	universeId: string,
	entryProposalId: string,
	locale: Locale
): Promise<EntryLink[]> {
	const rows = await pendingLinkRows(db, universeId, entryProposalId);
	if (rows.length === 0) return [];
	const resolved = await resolveCandidates(db, rows);
	const candidates = enrichCandidates(resolved);

	// The other ends that are themselves new entries: waiting, made, or turned down.
	const others = rows.flatMap((row) => {
		if (row.kind === 'relation') {
			return [row.targetEntityProposalId, row.relatedEntityProposalId];
		}
		return (row.patch as RelationTypeVocabPatch).relations.flatMap((r) => [
			r.fromProposalId,
			r.toProposalId
		]);
	});
	const ids = [...new Set(others.filter((id): id is string => !!id && id !== entryProposalId))];
	const ends = ids.length
		? await db
				.select({ id: proposal.id, outcome: proposal.outcome, patch: proposal.patch })
				.from(proposal)
				.where(and(eq(proposal.universeId, universeId), inArray(proposal.id, ids)))
		: [];
	const outcomes = new Map(ends.map((end) => [end.id, end.outcome]));

	const drafted = new Map(
		ends.map((end) => [end.id, (end.patch as { type?: string } | null)?.type ?? null])
	);
	const label = messages(locale).relationTypeLabel;
	return rows.flatMap((row, index): EntryLink[] => {
		const candidate = candidates[index]!;
		if (row.kind === 'relation') {
			const other =
				row.targetEntityProposalId === entryProposalId
					? { id: row.targetEntityId ? null : row.relatedEntityProposalId, at: 'to' }
					: { id: row.relatedEntityId ? null : row.targetEntityProposalId, at: 'from' };
			const waiting =
				other.id && !(other.at === 'to' ? row.relatedEntityId : row.targetEntityId)
					? other.at === 'to'
						? candidate.relatedName
						: candidate.targetName
					: null;
			const isFrom = row.targetEntityProposalId === entryProposalId;
			const far = isFrom ? resolved[index]!.relatedEntity : resolved[index]!.targetEntity;
			const farProposal = isFrom ? row.relatedEntityProposalId : row.targetEntityProposalId;
			return [
				{
					key: row.id,
					id: row.id,
					type: null,
					inverse: null,
					kinds: null,
					traits: [],
					rationale: row.rationale,
					isFrom,
					otherKind: far?.type ?? drafted.get(farProposal ?? '') ?? null,
					from: candidate.targetName ?? '?',
					label:
						(candidate.relationKey ? label(candidate.relationKey)?.label : undefined) ??
						candidate.relationLabel ??
						'?',
					to: candidate.relatedName ?? '?',
					fromEnd: row.targetEntityProposalId ?? row.targetEntityId,
					toEnd: row.relatedEntityProposalId ?? row.relatedEntityId,
					waitingFor: waiting,
					version: candidate.version,
					evidence: quoting(candidate.evidenceViews, row.evidence, [
						(isFrom ? candidate.relatedName : candidate.targetName) ?? '',
						(isFrom ? candidate.targetName : candidate.relatedName) ?? ''
					]),
					caveat: candidate.evidenceCaveat
				}
			];
		}
		const vocab = candidate.relationVocab!;
		const word = (vocab.key ? label(vocab.key)?.label : undefined) ?? vocab.label;
		return (row.patch as RelationTypeVocabPatch).relations.flatMap((waiting, at): EntryLink[] => {
			const mine =
				waiting.fromProposalId === entryProposalId || waiting.toProposalId === entryProposalId;
			if (!mine) return [];
			const other =
				waiting.fromProposalId === entryProposalId
					? { entity: waiting.toEntityId, proposal: waiting.toProposalId, side: 'to' as const }
					: {
							entity: waiting.fromEntityId,
							proposal: waiting.fromProposalId,
							side: 'from' as const
						};
			const outcome =
				other.entity || !other.proposal || other.proposal === entryProposalId
					? null
					: outcomes.get(other.proposal);
			// A link to an entry the GM turned down will never be made.
			if (outcome === 'rejected') return [];
			const shown = vocab.relations[at]!;
			const isFrom = waiting.fromProposalId === entryProposalId;
			const far = vocab.relations[at]!;
			const brings = vocab.kind !== 'relation_type_reuse';
			return [
				{
					key: `${row.id}:${at}`,
					id: row.id,
					inverse: brings ? vocab.inverseLabel : null,
					kinds: brings ? { from: vocab.allowedFrom, to: vocab.allowedTo } : null,
					traits: brings ? characteristicFlags(vocab.characteristics) : [],
					rationale: far.rationale,
					isFrom,
					otherKind:
						(isFrom
							? resolved[index]!.relationVocab!.relations[at]!.toEntity?.type
							: resolved[index]!.relationVocab!.relations[at]!.fromEntity?.type) ??
						drafted.get(other.proposal ?? '') ??
						null,
					type:
						vocab.kind === 'relation_type_new'
							? 'new'
							: vocab.kind === 'relation_type_widen'
								? 'widen'
								: 'reuse',
					from: shown.fromName ?? '?',
					label: word,
					to: shown.toName ?? '?',
					fromEnd: waiting.fromProposalId ?? waiting.fromEntityId ?? null,
					toEnd: waiting.toProposalId ?? waiting.toEntityId ?? null,
					waitingFor:
						outcome === 'pending'
							? ((other.side === 'to' ? shown.toName : shown.fromName) ?? '?')
							: null,
					version: candidate.version,
					evidence: quoting(shown.evidenceViews, waiting.evidence, [
						(isFrom ? shown.toName : shown.fromName) ?? '',
						(isFrom ? shown.fromName : shown.toName) ?? ''
					]),
					caveat: shown.evidenceCaveat
				}
			];
		});
	});
}
