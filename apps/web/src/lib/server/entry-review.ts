/**
 * LOR-1594 (RD8, RD9): what the pane beside an entry holds about change, in one read: what the
 * entry's own saves touch (to draft, then to decide), what is proposed for the entry itself,
 * the names a reading found that no entry goes by, and whether the latest save is still being
 * read. Read only: the writes are the page's own actions and the review endpoint.
 */
import {
	and,
	asc,
	desc,
	eq,
	inArray,
	isNull,
	priceOf,
	sql,
	type Db,
	type ProposalRow
} from '@canonry/db';
import { proposal, proposalPlan, revision } from '@canonry/db/schema';
import { semanticDiff, type CandidateEvidence, type FactChange } from '@canonry/copilot';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { latestSaveJob, type SaveJob } from '#lib/server/jobs/store.ts';
import {
	enrichCandidates,
	hasDraftedPatch,
	resolveCandidates,
	reviewableProposalsForEntity,
	type DiffCandidate,
	type ProposalCandidate
} from '#lib/server/proposals.ts';

/** The sentence a candidate is shown with (guardrail 3). */
export interface ReviewSentence {
	quote: string;
	/** `changed`: a sentence of the edit. `mentions`: a sentence of the touched entry. */
	from: 'changed' | 'mentions';
	entryName: string;
}

export interface UndraftedCandidate {
	id: string;
	name: string;
	slug: string | null;
	rationale: string;
	sentence: ReviewSentence | null;
}

/** A name a reading found in this entry that no entry goes by, waiting for the GM's click. */
export interface NewName {
	id: string;
	name: string;
	kind: string;
	/** The sentence it was read in (guardrail 3). */
	quote: string;
}

export interface EntryReview {
	/** `propagate.diff`: what one draft costs. */
	price: number;
	undrafted: UndraftedCandidate[];
	/** Waiting for a decision: what the saves touched, then what is proposed for this entry. */
	drafted: DiffCandidate[];
	sentences: Record<string, ReviewSentence>;
	/** Proposals for this entry that another entry's plan has not drafted yet. */
	awaitingElsewhere: { count: number; planId: string | null };
	newNames: NewName[];
	job: SaveJob | null;
}

function sentenceFor(
	candidate: ProposalCandidate,
	changes: FactChange[],
	editedName: string
): ReviewSentence | null {
	const evidence = Array.isArray(candidate.proposal.evidence)
		? (candidate.proposal.evidence as CandidateEvidence[])
		: [];
	const mention = evidence.find((item) => item.kind === 'mention');
	if (mention?.kind === 'mention' && mention.direction === 'reverse') {
		return {
			quote: stripMentionSyntax(mention.sourceSentence),
			from: 'mentions',
			entryName: candidate.targetEntity?.name ?? editedName
		};
	}
	const quote = mention?.kind === 'mention' ? mention.sourceSentence : changes[0]?.statement;
	return quote
		? { quote: stripMentionSyntax(quote), from: 'changed', entryName: editedName }
		: null;
}

/** What each revision changed from the one before it. */
async function changesByRevision(db: Db, ids: string[]): Promise<Map<string, FactChange[]>> {
	if (ids.length === 0) return new Map();
	const saved = await db
		.select({ id: revision.id, body: revision.body, parentId: revision.parentRevisionId })
		.from(revision)
		.where(inArray(revision.id, ids));
	const parentIds = saved.flatMap((row) => (row.parentId ? [row.parentId] : []));
	const parents = parentIds.length
		? await db
				.select({ id: revision.id, body: revision.body })
				.from(revision)
				.where(inArray(revision.id, parentIds))
		: [];
	const bodyOf = new Map(parents.map((row) => [row.id, row.body]));
	return new Map(
		saved.map((row) => [
			row.id,
			semanticDiff((row.parentId ? bodyOf.get(row.parentId) : undefined) ?? '', row.body)
		])
	);
}

/** The pending candidates of the plans this entry's saves made, oldest plan first. */
export async function savePlanCandidates(
	db: Db,
	universeId: string,
	entityId: string
): Promise<{ row: ProposalRow; triggerRevisionId: string | null }[]> {
	return db
		.select({ row: proposal, triggerRevisionId: proposalPlan.triggerRevisionId })
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'pending'),
				eq(proposalPlan.trigger, 'save'),
				eq(proposalPlan.triggerEntityId, entityId)
			)
		)
		.orderBy(asc(proposalPlan.createdAt), asc(proposal.rank));
}

/** The changes behind a plan, which the drafting step writes each diff against. */
export async function planChanges(db: Db, triggerRevisionId: string | null): Promise<FactChange[]> {
	if (!triggerRevisionId) return [];
	return (await changesByRevision(db, [triggerRevisionId])).get(triggerRevisionId) ?? [];
}

async function newNamesFor(db: Db, universeId: string, entityId: string): Promise<NewName[]> {
	const rows = await db
		.select({ id: proposal.id, patch: proposal.patch, evidence: proposal.evidence })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'pending'),
				eq(proposal.kind, 'draft_entity'),
				eq(proposal.trigger, 'save'),
				isNull(proposal.planId),
				sql`${proposal.evidence} -> 0 ->> 'entityId' = ${entityId}`
			)
		)
		.orderBy(desc(proposal.createdAt));
	return rows.map((row) => {
		const patch = row.patch as { name: string; type: string };
		const [first] = row.evidence as { quote: string }[];
		return {
			id: row.id,
			name: patch.name,
			kind: patch.type,
			quote: stripMentionSyntax(first!.quote)
		};
	});
}

export async function entryReview(
	db: Db,
	universeId: string,
	entry: { id: string; name: string }
): Promise<EntryReview> {
	const [rows, incoming, newNames, job, price] = await Promise.all([
		savePlanCandidates(db, universeId, entry.id),
		reviewableProposalsForEntity(db, universeId, entry.id),
		newNamesFor(db, universeId, entry.id),
		latestSaveJob(db, universeId, entry.id),
		priceOf(db, 'propagate.diff')
	]);

	const [candidates, changes] = await Promise.all([
		resolveCandidates(
			db,
			rows.map((r) => r.row)
		),
		changesByRevision(db, [
			...new Set(rows.flatMap((r) => (r.triggerRevisionId ? [r.triggerRevisionId] : [])))
		])
	]);

	const sentences: Record<string, ReviewSentence> = {};
	const undrafted: UndraftedCandidate[] = [];
	const drafted: ProposalCandidate[] = [];
	for (const [index, candidate] of candidates.entries()) {
		const { triggerRevisionId } = rows[index]!;
		const sentence = sentenceFor(
			candidate,
			(triggerRevisionId ? changes.get(triggerRevisionId) : undefined) ?? [],
			entry.name
		);
		if (hasDraftedPatch(candidate.proposal.patch)) {
			drafted.push(candidate);
			if (sentence) sentences[candidate.proposal.id] = sentence;
		} else {
			undrafted.push({
				id: candidate.proposal.id,
				name: candidate.targetEntity?.name ?? entry.name,
				slug: candidate.targetEntity?.slug ?? null,
				rationale: candidate.proposal.rationale,
				sentence
			});
		}
	}

	return {
		price: price.credits,
		undrafted,
		drafted: [...enrichCandidates(drafted), ...incoming.reviewable],
		sentences,
		awaitingElsewhere: incoming.awaitingDiff,
		newNames,
		job
	};
}
