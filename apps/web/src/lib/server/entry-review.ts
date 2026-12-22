/**
 * LOR-1594 (RD8, RD9): what the pane beside an entry holds about change, in one read: what the
 * entry's own saves touch (to draft, then to decide), what is proposed for the entry itself,
 * the names a reading found that no entry goes by, and whether the latest save is still being
 * read. Read only: the writes are the page's own actions and the review endpoint.
 */
import { priceShown, providerFor } from '#lib/server/own-key.ts';
import {
	and,
	asc,
	desc,
	eq,
	inArray,
	isNull,
	sql,
	type Db,
	type ProposalRow
} from '@canonry/db';
import { proposal, proposalPlan, revision } from '@canonry/db/schema';
import {
	AUDIT_PAIR_CAP,
	semanticDiff,
	type CandidateEvidence,
	type FactChange
} from '@canonry/copilot';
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

/** The changes of several saves, in the order given, which the drafting step writes each diff
 * against. */
export async function savedChanges(
	db: Db,
	triggerRevisionIds: (string | null)[]
): Promise<FactChange[]> {
	const ids = [...new Set(triggerRevisionIds.filter((id) => id !== null))];
	const changes = await changesByRevision(db, ids);
	return ids.flatMap((id) => changes.get(id) ?? []);
}

/** Saves of the same entry can each list the same other entry before anything is drafted. The
 * GM sees, pays for and drops one per entry: the newest save's. Takes the rows oldest first and
 * answers the undrafted ones, grouped by the entry they touch, newest last in each group. */
export function undraftedByTarget<T extends { row: ProposalRow }>(rows: T[]): T[][] {
	const groups = new Map<string, T[]>();
	for (const item of rows) {
		if (hasDraftedPatch(item.row.patch)) continue;
		const key = item.row.targetEntityId ?? item.row.id;
		groups.set(key, [...(groups.get(key) ?? []), item]);
	}
	return [...groups.values()];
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

/** RD9: the most one save can spend at the current prices, which is what the Save button says.
 * A save is read once (`reading.extract`), planned once (`propagate.plan`) and audited one
 * statement pair at a time, up to `AUDIT_PAIR_CAP`. Indexing is priced per chunk at nothing and
 * is not part of it. All of it runs on the `cheap` model, so it is nothing on the saver's own key
 * for it. */
export async function savePriceCeiling(db: Db, userId: string): Promise<number> {
	const cheap = await providerFor(db, 'cheap');
	const [reading, plan, audit] = await Promise.all([
		priceShown(db, userId, 'reading.extract', cheap),
		priceShown(db, userId, 'propagate.plan', cheap),
		priceShown(db, userId, 'audit.flag', cheap)
	]);
	return reading + plan + AUDIT_PAIR_CAP * audit;
}

export async function entryReview(
	db: Db,
	universeId: string,
	entry: { id: string; name: string },
	userId: string
): Promise<EntryReview> {
	// The job is read before anything it writes: a job seen as done then has its plan in what is
	// read next, where reading both at once could answer "done" with nothing to show for it.
	const job = await latestSaveJob(db, universeId, entry.id);
	const [rows, incoming, newNames, price] = await Promise.all([
		savePlanCandidates(db, universeId, entry.id),
		reviewableProposalsForEntity(db, universeId, entry.id),
		newNamesFor(db, universeId, entry.id),
		providerFor(db, 'premium').then((provider) =>
			priceShown(db, userId, 'propagate.diff', provider)
		)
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

	const sentenceOf = new Map(
		candidates.map((candidate, index) => {
			const { triggerRevisionId } = rows[index]!;
			return [
				candidate.proposal.id,
				sentenceFor(
					candidate,
					(triggerRevisionId ? changes.get(triggerRevisionId) : undefined) ?? [],
					entry.name
				)
			];
		})
	);
	const candidateOf = new Map(candidates.map((candidate) => [candidate.proposal.id, candidate]));

	const sentences: Record<string, ReviewSentence> = {};
	const drafted = candidates.filter((candidate) => hasDraftedPatch(candidate.proposal.patch));
	for (const candidate of drafted) {
		const sentence = sentenceOf.get(candidate.proposal.id);
		if (sentence) sentences[candidate.proposal.id] = sentence;
	}
	const undrafted: UndraftedCandidate[] = undraftedByTarget(rows).map((group) => {
		const candidate = candidateOf.get(group.at(-1)!.row.id)!;
		return {
			id: candidate.proposal.id,
			name: candidate.targetEntity?.name ?? entry.name,
			slug: candidate.targetEntity?.slug ?? null,
			rationale: candidate.proposal.rationale,
			sentence: sentenceOf.get(candidate.proposal.id) ?? null
		};
	});

	return {
		price,
		undrafted,
		drafted: [...enrichCandidates(drafted), ...incoming.reviewable],
		sentences,
		awaitingElsewhere: incoming.awaitingDiff,
		newNames,
		job
	};
}
