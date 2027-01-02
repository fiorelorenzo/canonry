/**
 * LOR-1594 (RD8, RD9): what the pane beside an entry holds about change, in one read: what the
 * entry's own saves touch (to draft, then to decide), what is proposed for the entry itself,
 * the names a reading found that no entry goes by, and whether the latest save is still being
 * read. Read only: the writes are the page's own actions and the review endpoint.
 */
import { OwnKeyError } from '@canonry/ai';
import { ownKeyMessage, priceShown, providerFor } from '#lib/server/own-key.ts';
import {
	and,
	asc,
	desc,
	eq,
	inArray,
	isNull,
	dropCandidateFromPlan,
	quoted,
	sql,
	type Db,
	type ProposalRow
} from '@canonry/db';
import { entity, proposal, proposalPlan, revision } from '@canonry/db/schema';
import {
	MissingGatewayEnvError,
	InsufficientCreditsError,
	ModelNotConfiguredError,
	UnknownProviderError
} from '@canonry/ai';
import {
	AiDisabledError,
	EntryTooLongError,
	AUDIT_PAIR_CAP,
	generatePlanDiffs,
	semanticDiff,
	type CandidateEvidence,
	type FactChange
} from '@canonry/copilot';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { identityGateway, modelFactory } from '#lib/server/copilot.ts';
import { latestSaveJob, type SaveJob } from '#lib/server/jobs/store.ts';
import {
	enrichCandidates,
	hasDraftedPatch,
	resolveCandidates,
	reviewableProposalsForEntity,
	type DiffCandidate,
	type ProposalCandidate
} from '#lib/server/proposals.ts';
import { MAX_ENTRY_BODY_CHARS } from '#lib/bounds.ts';

/** The sentence a candidate is shown with (guardrail 3). */
export interface ReviewSentence {
	quote: string;
	/** `changed`: a sentence of the edit. `mentions`: a sentence of the touched entry. */
	from: 'changed' | 'mentions';
	entryName: string;
	/** The entry the sentence is in, to open it from a card. */
	entryId?: string;
	/** What the entry says now instead of the quote, for a draft to be checked. */
	now?: string;
}

export interface UndraftedCandidate {
	id: string;
	name: string;
	slug: string | null;
	rationale: string;
	sentence: ReviewSentence | null;
}

/** An entry a save's plan names (LOR-2237: the map's wave goes to these). */
export interface TouchedEntry {
	id: string;
	slug: string;
	name: string;
	type: string;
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
	/** The other entries the plan of the latest save names and nobody has decided yet. */
	touched: TouchedEntry[];
	newNames: NewName[];
	job: SaveJob | null;
}

function sentenceFor(
	candidate: ProposalCandidate,
	changes: FactChange[],
	editedName: string,
	/** Whether the edited entry still holds a sentence: none other is quoted (LOR-2277). */
	stands: (sentence: string) => boolean,
	editedId?: string
): ReviewSentence | null {
	const evidence = Array.isArray(candidate.proposal.evidence)
		? (candidate.proposal.evidence as CandidateEvidence[])
		: [];
	const mention = evidence.find((item) => item.kind === 'mention');
	if (mention?.kind === 'mention' && mention.direction === 'reverse') {
		return {
			quote: stripMentionSyntax(mention.sourceSentence),
			from: 'mentions',
			entryName: candidate.targetEntity?.name ?? editedName,
			entryId: candidate.targetEntity?.id ?? editedId,
			now: mention.now && stripMentionSyntax(mention.now)
		};
	}
	// A changed sentence that stands, the one naming the entry where there is one.
	const changed = changes.filter((c) => c.kind !== 'removed' && stands(c.statement));
	const target = candidate.targetEntity?.name.toLowerCase();
	const quote =
		mention?.kind === 'mention'
			? mention.sourceSentence
			: (changed.find((c) => target && c.statement.toLowerCase().includes(target)) ?? changed[0])
					?.statement;
	return quote
		? {
				quote: stripMentionSyntax(quote),
				from: 'changed',
				entryName: editedName,
				entryId: editedId,
				now:
					mention?.kind === 'mention' && mention.now ? stripMentionSyntax(mention.now) : undefined
			}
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
		.orderBy(asc(proposalPlan.createdAt), asc(proposal.rank), asc(proposal.createdAt));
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
	userId: string,
	locale: Locale
): Promise<EntryReview> {
	// The job is read before anything it writes: a job seen as done then has its plan in what is
	// read next, where reading both at once could answer "done" with nothing to show for it.
	const job = await latestSaveJob(db, universeId, entry.id);
	const [rows, incoming, newNames, price] = await Promise.all([
		savePlanCandidates(db, universeId, entry.id),
		reviewableProposalsForEntity(db, universeId, entry.id, locale),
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

	const [current] = await db
		.select({ body: entity.body })
		.from(entity)
		.where(eq(entity.id, entry.id));
	const stands = quoted(current?.body ?? '');

	const sentenceOf = new Map(
		candidates.map((candidate, index) => {
			const { triggerRevisionId } = rows[index]!;
			return [
				candidate.proposal.id,
				sentenceFor(
					candidate,
					(triggerRevisionId ? changes.get(triggerRevisionId) : undefined) ?? [],
					entry.name,
					stands,
					entry.id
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

	const touched = new Map(
		candidates.flatMap((candidate, index) => {
			const target = candidate.targetEntity;
			if (!target || target.id === entry.id || rows[index]!.triggerRevisionId !== job?.revisionId)
				return [];
			const { id, slug, name, type } = target;
			return [[id, { id, slug, name, type }] as const];
		})
	);

	return {
		price,
		undrafted,
		drafted: [...enrichCandidates(drafted), ...incoming.reviewable],
		sentences,
		awaitingElsewhere: incoming.awaitingDiff,
		touched: job?.revisionId ? [...touched.values()] : [],
		newNames,
		job
	};
}

/** The sentence behind one candidate of a save (guardrail 3), or null for a proposal no save
 * of an entry made. */
export async function sentenceForProposal(
	db: Db,
	proposalId: string
): Promise<ReviewSentence | null> {
	const [found] = await db
		.select({
			row: proposal,
			triggerRevisionId: proposalPlan.triggerRevisionId,
			editedName: entity.name,
			editedId: entity.id,
			editedBody: entity.body
		})
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.innerJoin(entity, eq(proposalPlan.triggerEntityId, entity.id))
		.where(and(eq(proposal.id, proposalId), eq(proposalPlan.trigger, 'save')));
	if (!found) return null;
	const [candidate] = await resolveCandidates(db, [found.row]);
	return sentenceFor(
		candidate!,
		await savedChanges(db, [found.triggerRevisionId]),
		found.editedName,
		quoted(found.editedBody),
		found.editedId
	);
}

/** Why drafting stopped. What was drafted before it stays drafted. */
export type DraftRefusal =
	'aiOff' | 'outOfCredits' | 'cannotDraft' | OwnKeyError | EntryTooLongError;

/**
 * Drafts the listed candidates of one entry's saves and nothing else: the button carried the
 * price of exactly those. A listed candidate stands for every undrafted one its entry's saves
 * made for the same other entry, and the older ones go once there is a draft.
 */
export async function draftForEntry(
	db: Db,
	input: {
		universeId: string;
		entry: { id: string; name: string };
		listed: ReadonlySet<unknown>;
		userId: string;
		locale: Locale;
	}
): Promise<{ refused: DraftRefusal | null; unchanged: number }> {
	const { universeId, entry, listed, userId, locale } = input;
	const groups = undraftedByTarget(await savePlanCandidates(db, universeId, entry.id))
		.map((group) => group.slice(0, group.findIndex((c) => listed.has(c.row.id)) + 1))
		.filter((group) => group.length > 0);
	const chosen = new Set(groups.map((group) => group.at(-1)!.row.id));
	const diff = await savedChanges(
		db,
		groups.flat().map((c) => c.triggerRevisionId)
	);
	const plans = new Set(groups.flatMap((group) => group.at(-1)!.row.planId ?? []));
	let refused: DraftRefusal | null = null;
	/** An entry left out of a batch that was otherwise drafted. */
	let tooLong: string | undefined;
	try {
		for (const planId of plans) {
			const result = await generatePlanDiffs({
				db,
				userId,
				universeId,
				planId,
				editedEntityId: entry.id,
				editedEntityName: entry.name,
				diff,
				// The reader's language for each diff's summary; the target entry's own for the
				// drafted prose, which `generatePlanDiffs` reads per candidate (SPEC.md §17).
				locale,
				modelFactory,
				gateway: identityGateway,
				proposalIds: chosen
			});
			tooLong ??= result.tooLong[0];
		}
	} catch (err) {
		if (err instanceof OwnKeyError) refused = err;
		else if (err instanceof AiDisabledError) refused = 'aiOff';
		else if (err instanceof InsufficientCreditsError) refused = 'outOfCredits';
		else if (
			err instanceof MissingGatewayEnvError ||
			err instanceof ModelNotConfiguredError ||
			err instanceof UnknownProviderError
		) {
			console.error(
				JSON.stringify({ event: 'entry_draft_failed', universeId, error: err.message })
			);
			refused = 'cannotDraft';
		} else throw err;
	}
	// An older save's candidate for the same entry is covered by the draft, once there is one.
	const after = await savePlanCandidates(db, universeId, entry.id);
	const drafted = new Set(after.filter((c) => hasDraftedPatch(c.row.patch)).map((c) => c.row.id));
	// A writer with nothing to say takes its card away, and the older ones are answered too.
	const waiting = new Set(after.map((c) => c.row.id));
	let unchanged = 0;
	for (const group of groups) {
		const latest = group.at(-1)!.row.id;
		if (waiting.has(latest) && !drafted.has(latest)) continue;
		if (!waiting.has(latest)) unchanged++;
		for (const older of group.slice(0, -1)) {
			await dropCandidateFromPlan(db, { universeId, proposalId: older.row.id, discard: true });
		}
	}
	return {
		refused: refused ?? (tooLong === undefined ? null : new EntryTooLongError(tooLong)),
		unchanged
	};
}

/** The HTTP status and the words each refusal to draft answers with. */
export function draftRefusal(refused: DraftRefusal, locale: Locale) {
	if (refused instanceof OwnKeyError) {
		return { status: 502, message: ownKeyMessage(locale, refused)! };
	}
	const t = messages(locale);
	if (refused instanceof EntryTooLongError) {
		const message = t.limits.entryTooLong(refused.entryName, MAX_ENTRY_BODY_CHARS);
		return { status: 400, message };
	}
	const [status, message] = {
		aiOff: [403, t.entry.complete.aiOff] as const,
		outOfCredits: [402, t.entry.review.outOfCredits] as const,
		cannotDraft: [503, t.entry.review.cannotDraft] as const
	}[refused];
	return { status, message };
}

/**
 * Drops an undrafted candidate. The row on screen stands for every undrafted candidate of its
 * entry's saves that touches the same entry, so they go together.
 */
export async function dropUndrafted(
	db: Db,
	universeId: string,
	proposalId: string
): Promise<string[]> {
	const [mine] = await db
		.select({ triggerEntityId: proposalPlan.triggerEntityId, trigger: proposalPlan.trigger })
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.where(and(eq(proposal.universeId, universeId), eq(proposal.id, proposalId)));
	const group =
		mine?.trigger === 'save' && mine.triggerEntityId
			? undraftedByTarget(await savePlanCandidates(db, universeId, mine.triggerEntityId)).find(
					(rows) => rows.some((c) => c.row.id === proposalId)
				)
			: undefined;
	const ids = group?.map((c) => c.row.id) ?? [proposalId];
	for (const id of ids) {
		await dropCandidateFromPlan(db, { universeId, proposalId: id });
	}
	return ids;
}

/** The entries whose saves made the listed candidates. */
export async function savedEntriesOf(
	db: Db,
	universeId: string,
	proposalIds: string[]
): Promise<{ id: string; name: string }[]> {
	if (proposalIds.length === 0) return [];
	return db
		.selectDistinct({ id: entity.id, name: entity.name })
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.innerJoin(entity, eq(proposalPlan.triggerEntityId, entity.id))
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposalPlan.trigger, 'save'),
				inArray(proposal.id, proposalIds)
			)
		);
}
