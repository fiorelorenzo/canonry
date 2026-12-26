/**
 * The one card a surface asks for by proposal id: a change (with the sentence behind it where a
 * save made it), a flag, or a name no entry goes by. Universe-scoped: a proposal of another
 * universe reads as absent.
 */
import { importRationaleOf } from '@canonry/copilot';
import { eq, sameAsOptions, type Db } from '@canonry/db';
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
import {
	enrichCandidates,
	getProposal,
	hasDraftedPatch,
	resolveCandidates,
	type DiffCandidate
} from '#lib/server/proposals.ts';

export type DecisionCardData =
	| { type: 'change'; candidate: DiffCandidate; sentence: ReviewSentence | null }
	| { type: 'flag'; flag: FlagView; outcome: string }
	| { type: 'name'; name: NewName; entryName: string | null; outcome: string };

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
		return flag ? { type: 'flag', flag: flagView(flag, locale), outcome: row.outcome } : null;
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
			outcome: row.outcome
		};
	}

	// LOR-2002: the question "is this the same as X?", with what each of the two says. The
	// card's reason counts what is offered now, not what the import first had in mind.
	const options = await sameAsOptions(db, row);
	const evidence = row.evidence as { reason?: { code?: string } } | null;
	const asked =
		row.outcome === 'pending' && evidence?.reason?.code === 'ambiguous'
			? {
					...row,
					evidence: {
						...evidence,
						ambiguousCandidateIds: options.map((option) => option.id),
						...(options.length > 0
							? { reason: { code: 'ambiguous', count: options.length } }
							: { reason: { code: 'extracted' }, similarity: null })
					}
				}
			: row;
	const rationale = importRationaleOf(asked.evidence, locale) ?? row.rationale;
	const [candidate] = enrichCandidates(await resolveCandidates(db, [{ ...asked, rationale }]));
	const sameAs = options.map(({ id, name, text, path }) => ({
		id,
		name,
		path,
		excerpt: stripMentionSyntax(text).slice(0, 280)
	}));
	return {
		type: 'change',
		candidate: { ...candidate!, sameAs },
		sentence: await sentenceForProposal(db, proposalId)
	};
}
