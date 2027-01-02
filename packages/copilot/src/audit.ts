/**
 * Audit (SPEC.md §5.2, issue #55): "runs on the sub-graph touched by recent edits,
 * produces at most a handful of flags, and each flag carries the two statements that
 * disagree." Guardrail 7: never promise consistency - contradiction detection sits at
 * F1 ~52%, barely better than a coin flip, so a flag is a question addressed to the GM,
 * never a finding addressed at the canon (C9, `docs/design/DECISIONS.md`).
 *
 * "The sub-graph touched by recent edits" is not a second notion of impact radius: it is
 * propagation's own (candidates.ts's `buildCandidatePool` over the edited entity's
 * semantic diff, SPEC.md §5.1 step 2), reused rather than redefined. Candidate PAIRS to
 * examine come from mention evidence only: a relation-only neighbour has no specific
 * sentence to compare against, while a mention hands over one exact statement on each
 * side, which is what guardrail 3's "which entry, which sentence" needs. A pair the
 * mention search never surfaces is never examined - this file invents no second
 * retrieval mechanism.
 *
 * Each candidate pair costs one `audit.flag` model call: a cheap-purpose yes/no judgment
 * plus a short topic phrase (ranking.ts's role, not diffs.ts's - nothing here drafts
 * prose). Charged whether or not the pair turns out to disagree, exactly like
 * `propagate.diff`'s per-candidate charge: the call happened and cost real tokens either
 * way. Every flag lands as `proposal(trigger: 'audit', kind: 'flag')` - the fifth kind,
 * added specifically because a flag has no patch and no accept path (guardrail 1's
 * `acceptProposal` refuses it outright with `ProposalCannotBeAcceptedError`); the only
 * decision it can register is `rejectProposal` ("Dismiss").
 */
import { resolveModel, withQuota, priceForUser } from '@canonry/ai';
import type { Db } from '@canonry/db';
import { createProposalPlan } from '@canonry/db';
import type { ProposalPlanRow, ProposalRow } from '@canonry/db';
import {
	LOCALE_NAMES,
	contentTokens,
	fenceSafeSentences,
	functionTokens,
	jaccard,
	LOCALES,
	locateSpan,
	tokenize,
	type Locale
} from '@canonry/lang';
import { generateObject } from 'ai';
import { z } from 'zod';
import { mentionsIn } from './candidates.js';
import { predicateWeight, type CandidateGraph, type GraphEntity } from './candidates.js';
import { loadClaimPairs, loadNeighbourhood, type AuditClaims } from './db-graph.js';
import { freshStatements, semanticDiff } from './diff.js';
import type { FactChange } from './diff.js';
import { routeModel } from './models.js';
import type { GatewayWrapper, ModelFactory, RoutedModel } from './models.js';
import { requireAiEnabled } from './propagate.js';
import { AUDIT_DISAGREEMENT, AUDIT_DISAGREEMENT_BARE, speechInstruction } from './speech.js';

/**
 * SPEC.md §5.2: "at most a handful of flags". 5 is a reading of "a handful", not a
 * measurement, and it bounds two different things: how many candidate pairs one run
 * examines (so the model is never billed more than a handful of times per audit) and,
 * transitively, how many flags a run can produce.
 *
 * Issue #278 measured the half of the question that needs no GM: whether the search even
 * finds five pairs, so whether the cap binds at all. `findCandidatePairs` run uncapped over
 * two worlds, once per simulated single-sentence edit and once per whole-entry write
 * (`pnpm --filter @canonry/bench audit-pairs`, `docs/eval.md`'s 2026-08-19 entry):
 *
 * | world | edit | median pairs | p90 | max | more than 5 |
 * | --- | --- | --- | --- | --- | --- |
 * | Valdoria Reach, 32 entries | one sentence | 3 | 8 | 10 | 22.9% |
 * | Valdoria Reach, 32 entries | whole entry | 5 | 8 | 12 | 43.8% |
 * | Valdris, 78 community notes | one sentence | 3 | 40 | 71 | 35.6% |
 * | Valdris, 78 community notes | whole entry | 13 | 45 | 71 | 82.1% |
 *
 * **So the cap binds, on roughly a quarter to a third of ordinary edits and on most newly
 * written entries, and it binds today rather than "once universes grow".** That is the
 * opposite of what this comment used to guess, and it changes why 5 stays: not because the
 * number is moot, but because it is load-bearing in both directions. Every pair past the cap
 * is one more charged `cheap` call, and uncapped the mention search would average 10.9 calls
 * per edit on a real 78-entry world with a tail at 71, so raising it is a spend decision as
 * much as a noise one.
 *
 * The other half - whether a GM stops reading at flag three - needs accept and dismiss
 * outcomes keyed by the flag's position in its run, which is `auditFlagOutcomes` in
 * `packages/db` and the "Audit flags by position" panel on `/admin/metrics`. That panel has
 * no rows yet, because nobody has used the audit at volume. **That number waits on real use,
 * and until it exists 5 stays**: the census says the cap matters, and says nothing about
 * which value is right. */
export const AUDIT_PAIR_CAP = 5;

/**
 * How many pairs the claim graph may add to what mentions found, in one save (LOR-1307), under
 * `AUDIT_PAIR_CAP` too. Without it the graph fills every free place: a faction whose members never
 * name it went from one call to five.
 */
export const AUDIT_GRAPH_PAIR_CAP = 2;

/**
 * Set to `1` to make every audit run also count the pairs it *could* have examined with no
 * cap, reported as `RunAuditResult.available` (issue #278). Off by default and deliberately
 * an environment variable rather than a setting: it is a measurement of the cap's own
 * binding rate, it costs a second uncapped pass over the universe's bodies, and it needs to
 * be switchable on a deployment without a migration or a UI. Nothing about a flag, a
 * proposal or a charge changes when it is on.
 */
const PAIR_CENSUS_ENV = 'CANONRY_AUDIT_PAIR_CENSUS';

export interface AuditFlagStatement {
	entityId: string;
	entityName: string;
	/** The exact sentence, quoted - guardrail 3's evidence, never a summary of it. */
	statement: string;
	/** Character offsets into that entity's current `body`, `[spanStart, spanEnd)`. */
	spanStart: number;
	spanEnd: number;
}

export interface WrittenAuditFlag {
	proposal: ProposalRow;
	statements: [AuditFlagStatement, AuditFlagStatement];
}

export interface RunAuditInput {
	db: Db;
	userId: string;
	universeId: string;
	editedEntityId: string;
	oldBody: string;
	newBody: string;
	/** SPEC.md §17 rule two (issue #123): the interface locale of whoever's session
	 * produced this audit run - every flag's rationale, and the topic phrase the model
	 * contributes to it, is written in this. */
	locale: Locale;
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
	/** Overrides `AUDIT_PAIR_CAP` - tests only; production never needs more than "a
	 * handful". */
	pairCap?: number;
	requestId?: string;
	/** The edited entry, named on the account's movements. */
	subject?: string | undefined;
	/** The saved revision, which the account's movements group a save by. */
	saveId?: string | undefined;
}

export interface RunAuditResult {
	/** Candidate pairs actually examined (and charged) - informational, for a caller that
	 * wants to say "audit ran" even when nothing disagreed. */
	examined: number;
	/** Pairs the uncapped search would have found, or `null` when the census is off, which
	 * is the default. `available > examined` is the cap binding; `available === examined`
	 * means the cap did nothing on this run. See `PAIR_CENSUS_ENV`. */
	available: number | null;
	plan: ProposalPlanRow | null;
	flags: WrittenAuditFlag[];
}

interface CandidatePair {
	a: AuditFlagStatement;
	b: AuditFlagStatement;
}

/** The sentence in `body` most similar (Jaccard word overlap) to `target`, or `null` for
 * an empty body. Used for the side of a pair that has no mention evidence of its own: a
 * candidate entity found via mention is one sentence away from a specific statement, but
 * the *edited* entity rarely names the candidate back, so its side of the pair is picked
 * by topical similarity rather than another mention scan. */
function mostSimilarSentence(body: string, target: string): string | null {
	const sentences = fenceSafeSentences(body).filter((s) => !s.startsWith('#'));
	if (sentences.length === 0) return null;
	const targetTokens = tokenize(target);
	let best: { sentence: string; score: number } | null = null;
	for (const sentence of sentences) {
		const score = jaccard(tokenize(sentence), targetTokens);
		if (!best || score > best.score) best = { sentence, score };
	}
	return best!.sentence;
}

function statementFor(entity: GraphEntity, sentence: string): AuditFlagStatement | null {
	const span = locateSpan(entity.body, sentence);
	if (!span) return null;
	return {
		entityId: entity.id,
		entityName: entity.name,
		statement: sentence,
		spanStart: span.start,
		spanEnd: span.end
	};
}

function editedSideFor(
	entity: GraphEntity,
	newBody: string,
	sentence: string
): AuditFlagStatement | null {
	const span = locateSpan(newBody, sentence);
	if (!span) return null;
	return {
		entityId: entity.id,
		entityName: entity.name,
		statement: sentence,
		spanStart: span.start,
		spanEnd: span.end
	};
}

/** Two sentences one claim-graph candidate is made of: what the edit wrote, and another
 * entry's sentence a claim ties to it (LOR-1307, `loadClaimPairs`). */
export interface ClaimPair {
	/** A sentence of the edit. */
	edited: string;
	entityId: string;
	/** A sentence of that entry. */
	other: string;
}

const FUNCTION_TOKENS = new Set(LOCALES.flatMap((locale) => [...functionTokens(locale)]));

/** A tie this heavy (who appoints, commands, employs, owns, protects, who is whose kin or
 * member) is worth a look even when the two entries share no word, as entries written in two
 * languages do not. */
const STRONG_TIE = 0.9;

/** The entries a claim somebody stated joins to the edited one: those whose tie still holds
 * first, then by what matters most, each with the two sentences that say most of the same words.
 * One that shares no word with the edit is looked at only when the tie is strong and still holds:
 * a place shared with half the world is not. */
function neighbourSentences(
	graph: CandidateGraph,
	editedId: string,
	fresh: readonly string[]
): ClaimPair[] {
	const ties = new Map<string, { weight: number; ended: boolean }>();
	for (const edge of graph.relations) {
		if (edge.derived) continue;
		const other =
			edge.fromId === editedId ? edge.toId : edge.toId === editedId ? edge.fromId : null;
		if (other === null || other === editedId) continue;
		const tie = { weight: predicateWeight(edge.key), ended: edge.ended === true };
		const known = ties.get(other);
		// A live tie beats an ended one, and between two of a kind the heavier one counts.
		const better =
			!known || (known.ended === tie.ended ? tie.weight > known.weight : known.ended && !tie.ended);
		if (better) ties.set(other, tie);
	}
	const written = fresh.map((sentence) => ({
		sentence,
		tokens: contentTokens(sentence, FUNCTION_TOKENS)
	}));

	const found: (ClaimPair & { weight: number; ended: boolean; score: number })[] = [];
	for (const other of graph.entities) {
		const tie = ties.get(other.id);
		if (tie === undefined) continue;
		let best: { edited: string; other: string; score: number } | null = null;
		for (const sentence of fenceSafeSentences(other.body)) {
			if (sentence.startsWith('#')) continue;
			const tokens = contentTokens(sentence, FUNCTION_TOKENS);
			for (const edit of written) {
				const score = jaccard(edit.tokens, tokens);
				const bare = !tie.ended && tie.weight >= STRONG_TIE;
				if ((score > 0 || bare) && (!best || score > best.score)) {
					best = { edited: edit.sentence, other: sentence, score };
				}
			}
		}
		if (best) found.push({ ...best, entityId: other.id, ...tie });
	}
	return found.sort(
		(a, b) => Number(a.ended) - Number(b.ended) || b.weight - a.weight || b.score - a.score
	);
}

/**
 * Candidate pairs from the touched sub-graph, deterministic. Mentions first, from opposite
 * directions:
 *
 * 1. Forward: a sentence the edit itself just added or changed names another entity in
 *    the universe (`mentionsIn`) - that sentence is the edited side's exact evidence, and
 *    the named entity's most topically similar sentence (`mostSimilarSentence`) is the
 *    other side.
 * 2. Reverse: some other entity's own body already names the entity that changed - that
 *    sentence is the *other* side's exact evidence, and the edited entity's most
 *    topically similar sentence (against the edit's new body) is the edited side.
 *
 * Then, in the room they leave and at most `AUDIT_GRAPH_PAIR_CAP` of them, the claim graph
 * (LOR-1307): the sentences of claims that could
 * disagree and that no rule judges (`claims.pairs`), and the entries a claim joins to the edited
 * one, save those a rule flag already asks about. The graph only adds: it never takes a place a
 * mention would have had.
 *
 * One pair per candidate entity (the first evidence found for it wins), ordered by which
 * step found it, capped at `cap` - "at most a handful" is true before any model is asked
 * anything.
 *
 * Exported for the pair census: `Number.POSITIVE_INFINITY` as `cap` yields everything the
 * search would have offered, which is how `AUDIT_PAIR_CAP`'s binding rate is measured
 * (issue #278, `packages/bench`'s `audit-pairs`, and the env-gated count in `runAudit`
 * below). No model is called on this path, so an uncapped census is free apart from the
 * pass over the bodies.
 */
export function findCandidatePairs(
	graph: CandidateGraph,
	editedEntity: GraphEntity,
	newBody: string,
	diff: FactChange[],
	cap: number,
	claims: AuditClaims = { pairs: [], ruled: new Set() }
): CandidatePair[] {
	const othersPool = graph.entities.filter((e) => e.id !== editedEntity.id);
	const seenEntityIds = new Set<string>();
	const pairs: CandidatePair[] = [];
	const freshSentences = freshStatements(diff);

	// Pass 1, forward: what the edit's new/changed text names.
	for (const sentence of freshSentences) {
		if (pairs.length >= cap) break;
		for (const hit of mentionsIn(sentence, othersPool)) {
			if (pairs.length >= cap) break;
			if (seenEntityIds.has(hit.entity.id)) continue;
			const otherBest = mostSimilarSentence(hit.entity.body, sentence);
			if (!otherBest) continue;
			const a = editedSideFor(editedEntity, newBody, sentence);
			const b = statementFor(hit.entity, otherBest);
			// Guardrail 3: a flag has to carry the sentence that produced it, so a pair whose
			// evidence cannot be located in its own body is dropped rather than flagged with
			// a span that points at the wrong text.
			if (!a || !b) continue;
			seenEntityIds.add(hit.entity.id);
			pairs.push({ a, b });
		}
	}

	// Pass 2, reverse: every other entity's own (unedited) body that already names the
	// entity that just changed - graph hops alone would miss this, the same gap
	// candidates.ts's own doc comment names for propagation's reverse-mention source.
	for (const other of othersPool) {
		if (pairs.length >= cap) break;
		if (seenEntityIds.has(other.id)) continue;
		for (const sentence of fenceSafeSentences(other.body)) {
			if (pairs.length >= cap) break;
			if (mentionsIn(sentence, [editedEntity]).length === 0) continue;
			const editedBest = mostSimilarSentence(newBody, sentence);
			if (!editedBest) continue;
			const a = editedSideFor(editedEntity, newBody, editedBest);
			const b = statementFor(other, sentence);
			if (!a || !b) continue;
			seenEntityIds.add(other.id);
			pairs.push({ a, b });
			break;
		}
	}

	// Then the claim graph.
	const mentioned = pairs.length;
	const byId = new Map(othersPool.map((e) => [e.id, e]));
	const neighbours = neighbourSentences(graph, editedEntity.id, freshSentences).filter(
		(candidate) => !claims.ruled.has(candidate.entityId)
	);
	for (const candidate of [...claims.pairs, ...neighbours]) {
		if (pairs.length >= cap || pairs.length - mentioned >= AUDIT_GRAPH_PAIR_CAP) break;
		const other = byId.get(candidate.entityId);
		if (!other || seenEntityIds.has(other.id)) continue;
		const a = editedSideFor(editedEntity, newBody, candidate.edited);
		const b = statementFor(other, candidate.other);
		if (!a || !b) continue;
		seenEntityIds.add(other.id);
		pairs.push({ a, b });
	}

	return pairs.slice(0, cap);
}

const FORBIDDEN_TOPIC_PATTERNS: RegExp[] = [
	/contradiction detected/i,
	/error:/i,
	/\d+\s*%/,
	/\bconsistent\b/i,
	/\binconsistent\b/i,
	/no conflicts? found/i,
	/fix this automatically/i
];

/** Guardrail 7, enforced in code rather than trusted to prompting alone: whatever short
 * topic phrase the model volunteers is checked against the exact forbidden vocabulary
 * C9's table named (`docs/design/DECISIONS.md`; the drawn table is in git history at c84c8f8) ("Contradiction detected.", a percentage,
 * "consistent" in either direction, "no conflicts found", "fix this automatically") before
 * it is allowed into a flag's rationale. A phrase that trips any of them is dropped, not
 * rewritten - the deterministic template below is always safe on its own. */
export function isGuardrailSafeTopic(topic: string): boolean {
	return !FORBIDDEN_TOPIC_PATTERNS.some((re) => re.test(topic));
}

/** Whether a topic phrase is not plainly in the other interface language (LOR-2172): it has the
 * other's function words and none of the reader's. A phrase with neither is let through, and so is
 * one that quotes a name in another language inside its own words. */
function isTopicInLocale(topic: string, locale: Locale): boolean {
	const tokens = [...tokenize(topic)];
	const own = functionTokens(locale);
	const foreign = LOCALES.filter((other) => other !== locale).map((other) => functionTokens(other));
	return (
		tokens.some((token) => own.has(token) && !foreign.some((set) => set.has(token))) ||
		!tokens.some((token) => !own.has(token) && foreign.some((set) => set.has(token)))
	);
}

/** The exact framing C9 (`docs/design/DECISIONS.md`) locks in verbatim, drawn in git history at c84c8f8: "X and Y do not agree
 * on <topic>." Never "detected", never a percentage, never a verdict - a question, not a
 * finding. SPEC.md §17 rule two (issue #123): a locale-templated framing per
 * `speech.ts`'s `AUDIT_DISAGREEMENT`/`AUDIT_DISAGREEMENT_BARE`, since this is exactly the
 * kind of user-facing speech this package writes without a model call. */
export function buildFlagRationale(
	entityAName: string,
	entityBName: string,
	topic: string,
	locale: Locale
): string {
	// The template ends the sentence itself.
	const trimmed = topic.trim().replace(/[.!?\s]+$/, '');
	if (trimmed.length > 0 && isGuardrailSafeTopic(trimmed) && isTopicInLocale(trimmed, locale)) {
		return AUDIT_DISAGREEMENT[locale](entityAName, entityBName, trimmed);
	}
	return AUDIT_DISAGREEMENT_BARE[locale](entityAName, entityBName);
}

const judgmentSchema = (locale: Locale) =>
	z.object({
		/** Written before the verdict (LOR-2172): a sentence with no subject, read beside another
		 * entry's, was taken to speak of whoever it names. */
		first: z
			.string()
			.describe('the first statement as one short sentence that names who or what it is about'),
		second: z
			.string()
			.describe('the second statement as one short sentence that names who or what it is about'),
		disagree: z.boolean(),
		/** A short noun phrase, e.g. "who led the watch through the second freeze" - never a
		 * verdict, a percentage or the word "consistent", and in the reader's language (all checked
		 * in code, not only asked for: see `buildFlagRationale`). */
		topic: z
			.string()
			.describe(`what they disagree about, in a few words of ${LOCALE_NAMES[locale]}`)
	});

const SYSTEM_PROMPT =
	'You are the Loremaster auditing two statements from different entries in a tabletop ' +
	'RPG wiki for a disagreement worth a human look. You are not a fact-checker and you are ' +
	'not certifying anything: contradiction detection this way is correct barely half the ' +
	'time, so judge only whether the two statements below could not both be true as ' +
	'written. To disagree, both must speak of the same thing and say of it what cannot hold ' +
	'at once. Two holders of a post that only one can hold do clash (two captains, two ' +
	'owners, two who are each said to be the keeper). Different details do not: two people ' +
	'can work at one place in different roles, one person can have two tasks, and a rule for ' +
	'when something happens does not deny who does it. A place can ' +
	'be south of one thing and up the coast from another, and distances, directions and ' +
	'journey times measured from different or unnamed places never clash. ' +
	'If they disagree, name the topic in a few words, exactly like "who led the ' +
	'watch through the second freeze" - never a verdict, never a percentage, never the word ' +
	'"consistent" or "inconsistent", never "contradiction detected" or "error". If they do ' +
	'not disagree (they are compatible, or about different things), say so.';

export interface StatementPairJudgment {
	disagree: boolean;
	topic: string;
	inputTokens: number;
	outputTokens: number;
}

export interface JudgeStatementPairInput {
	db: Db;
	userId: string;
	universeId: string;
	model: RoutedModel;
	locale: Locale;
	a: { entityName: string; statement: string };
	b: { entityName: string; statement: string };
	/** Passed straight through to `withQuota` so a retried run charges once. */
	requestId?: string;
	idempotencyKey?: string;
	/** The edited entry, named on the account's movements. */
	subject?: string | undefined;
	/** The saved revision, which the account's movements group a save by. */
	saveId?: string | undefined;
}

/**
 * One pair, one charged model call, the whole of what a model decides in an audit. Split
 * out of `runAudit` so the judgement has a seam of its own: it is the only place in this
 * package where a cheap model's answer is a yes or a no rather than prose, which makes it
 * the one audit behaviour that can be measured against labelled pairs instead of read.
 * `packages/bench` does exactly that when it picks the model for the `cheap` purpose, and
 * it has to be able to measure the shipped prompt rather than a copy of it that drifts.
 */
export async function judgeStatementPair(
	input: JudgeStatementPairInput
): Promise<StatementPairJudgment> {
	const judged = await withQuota(
		input.db,
		input.model.resolved,
		{
			userId: input.userId,
			universeId: input.universeId,
			agent: 'loremaster',
			operation: 'audit.flag',
			subject: input.subject,
			...(input.saveId ? { requestId: input.saveId } : {}),
			...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
			...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {})
		},
		() =>
			generateObject({
				model: input.model.languageModel,
				schema: judgmentSchema(input.locale),
				system: `${SYSTEM_PROMPT} ${speechInstruction(input.locale)}`,
				prompt:
					`${input.a.entityName}: "${input.a.statement}"\n\n` +
					`${input.b.entityName}: "${input.b.statement}"\n\n` +
					'Do these two statements disagree?'
			}),
		{
			extractUsage: (r) => ({
				inputTokens: r.usage.inputTokens ?? 0,
				outputTokens: r.usage.outputTokens ?? 0
			})
		}
	);
	return {
		disagree: judged.object.disagree,
		topic: judged.object.topic,
		inputTokens: judged.usage.inputTokens ?? 0,
		outputTokens: judged.usage.outputTokens ?? 0
	};
}

/** What an audit of one edit reads before it asks a model anything: what `findCandidatePairs`
 * needs, as a save loads it (exported so the eval measures the same thing). */
export async function loadAuditEvidence(
	db: Db,
	universeId: string,
	entityId: string,
	diff: FactChange[]
): Promise<{ graph: CandidateGraph; claims: AuditClaims }> {
	const fresh = freshStatements(diff);
	// The reading of this save has run already (LOR-1318), so its claims are here to pair.
	const claims = await loadClaimPairs(db, universeId, entityId, fresh);
	const sources = claims.pairs.map((pair) => pair.entityId);
	return { graph: await loadNeighbourhood(db, universeId, entityId, fresh, sources), claims };
}

/** SPEC.md §5.2, issue #55: audits the sub-graph a recent edit touched and writes at most
 * a handful of flags. Mirrors `planPropagation`'s shape (deterministic candidates first,
 * one charged model call per candidate) but has no diff-generation phase after it - a
 * flag is fully written the moment it is found, there is nothing left to spend on later.
 * Returns `plan: null` when nothing disagreed (including when the edit produced no
 * semantic change, or the touched sub-graph offered no mention-linked pair to examine at
 * all): nothing to see is not itself an event guardrail 7 wants surfaced. */
export async function runAudit(input: RunAuditInput): Promise<RunAuditResult> {
	await requireAiEnabled(input.db, input.universeId);

	const diff = semanticDiff(input.oldBody, input.newBody);
	if (diff.length === 0) return { examined: 0, available: null, plan: null, flags: [] };

	const { graph, claims } = await loadAuditEvidence(
		input.db,
		input.universeId,
		input.editedEntityId,
		diff
	);
	const editedEntity = graph.entities.find((e) => e.id === input.editedEntityId);
	if (!editedEntity) {
		throw new Error(`runAudit: unknown edited entity "${input.editedEntityId}"`);
	}

	const cap = input.pairCap ?? AUDIT_PAIR_CAP;
	const pairs = findCandidatePairs(graph, editedEntity, input.newBody, diff, cap, claims);
	// The census runs after the capped search, so it can never change which pairs get
	// examined or charged - it only counts what the cap turned away.
	const available =
		process.env[PAIR_CENSUS_ENV] === '1'
			? findCandidatePairs(
					graph,
					editedEntity,
					input.newBody,
					diff,
					Number.POSITIVE_INFINITY,
					claims
				).length
			: null;
	if (pairs.length === 0) return { examined: 0, available, plan: null, flags: [] };

	const cheapModel = routeModel(
		await resolveModel(input.db, 'cheap'),
		input.modelFactory,
		input.gateway
	);
	const price = await priceForUser(
		input.db,
		input.userId,
		'audit.flag',
		cheapModel.resolved.provider
	);

	const survivors: Array<{ pair: CandidatePair; topic: string }> = [];
	for (let i = 0; i < pairs.length; i++) {
		const pair = pairs[i]!;
		const judged = await judgeStatementPair({
			db: input.db,
			subject: input.subject,
			saveId: input.saveId,
			userId: input.userId,
			universeId: input.universeId,
			model: cheapModel,
			locale: input.locale,
			a: pair.a,
			b: pair.b,
			...(input.requestId !== undefined
				? { requestId: input.requestId, idempotencyKey: `${input.requestId}:${i}` }
				: {})
		});
		if (judged.disagree) survivors.push({ pair, topic: judged.topic });
	}

	if (survivors.length === 0) return { examined: pairs.length, available, plan: null, flags: [] };

	const first = survivors[0]!;
	const { plan, proposals } = await createProposalPlan(input.db, {
		universeId: input.universeId,
		trigger: 'audit',
		triggerEntityId: input.editedEntityId,
		summary: buildFlagRationale(
			first.pair.a.entityName,
			first.pair.b.entityName,
			first.topic,
			input.locale
		),
		candidateCap: cap,
		// Issue #508: what the flags this plan carries are worth at `audit.flag`'s price,
		// which is the one thing `proposal_plan.estimated_credits` means (see that column's
		// comment in @canonry/db). It counted every pair examined, including the ones that
		// agreed and produced no flag, which made it a record of the run's spend in a column
		// nothing else treats that way: that record is `model_call`, written per judged pair
		// by `judgeStatementPair` above, and it stays complete whatever this figure says.
		estimatedCredits: survivors.length * price.credits,
		locale: input.locale,
		candidates: survivors.map((s, index) => ({
			kind: 'flag' as const,
			targetEntityId: s.pair.a.entityId,
			relatedEntityId: s.pair.b.entityId,
			rationale: buildFlagRationale(
				s.pair.a.entityName,
				s.pair.b.entityName,
				s.topic,
				input.locale
			),
			evidence: [s.pair.a, s.pair.b],
			rank: index,
			// Issue #508: a flag is fully drafted and charged the moment it is found, so its
			// own row carries the real figure rather than the 0 it used to store, which is
			// what makes the plan screen's per-row credits honest for this trigger too.
			credits: price.credits
		}))
	});

	const flags: WrittenAuditFlag[] = proposals.map((proposal, index) => ({
		proposal,
		statements: [survivors[index]!.pair.a, survivors[index]!.pair.b]
	}));

	return { examined: pairs.length, available, plan, flags };
}
