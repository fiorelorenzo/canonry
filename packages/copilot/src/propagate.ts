/**
 * Propagation, end to end (SPEC.md §5.1): "on save, debounced, in the background" through
 * a semantic diff, a candidate set, a readable plan, and per-entry diffs. This file
 * orchestrates issues #48, #49, #50, #52 and #56's pieces; it writes nothing to canon
 * itself - `@canonry/db`'s `proposals.ts` is still the only place that happens, at accept.
 *
 * Two entry points, matching decision C3's split: `planPropagation` runs steps 1-3 (diff,
 * candidates, the readable plan a GM can edit before anything else is spent), and
 * `generatePlanDiffs` runs step 4 (the premium per-entry diffs) once the GM is done
 * dropping entries. Nothing calls `generatePlanDiffs` automatically - decision C3 exists
 * precisely so a GM can drop candidates for free between the two.
 */
import { resolveModel, priceForUser } from '@canonry/ai';
import { eq, type Db } from '@canonry/db';
import { entity, universe } from '@canonry/db/schema';
import {
	canonLanguageFor,
	MAX_ENTRY_BODY_CHARS,
	openSentences,
	plainWords,
	stripMentionSyntax,
	type Locale
} from '@canonry/lang';
import {
	createProposalPlan,
	openLinks,
	getProposalPlan,
	listProposalsForPlan,
	recordProposalDiff,
	rejectedProposalsFor,
	setProposalPlanStatus,
	dropCandidateFromPlan,
	ProposalHasDiffError,
	ProposalNotFoundError,
	type ProposalPlanRow,
	type ProposalRow
} from '@canonry/db';
import type { CandidateEvidence, CandidateGraph, EmbeddingMatch } from './candidates.js';
import { buildCandidatePool, graphNeighbors } from './candidates.js';
import { loadNeighbourhood } from './db-graph.js';
import type { FactChange } from './diff.js';
import { freshStatements, semanticDiff } from './diff.js';
import { writeEntityDiff } from './diffs.js';
import type { GatewayWrapper, ModelFactory } from './models.js';
import { routeModel } from './models.js';
import { writePlanRationale } from './ranking.js';
import { effectiveCap, scoreCandidates, type RejectionRecord } from './reject-signal.js';

/** One switch, shared by every Loremaster mode that generates - propagate, ask, complete,
 * audit - not a separate error per mode (mirrors `packages/media`'s own `AiDisabledError`,
 * which every media kind in that package reuses the same way). */
/** LOR-1972: an entry too long to send to a model at a drafted entry's flat price. */
export class EntryTooLongError extends Error {
	constructor(readonly entryName: string) {
		super(`"${entryName}" is too long to draft`);
		this.name = 'EntryTooLongError';
	}
}

export class AiDisabledError extends Error {
	constructor(universeId: string) {
		super(`universe "${universeId}" has generation switched off (guardrail 4)`);
		this.name = 'AiDisabledError';
	}
}

/** Guardrail 4: the switch stops generation completely. Checked first, before any model
 * resolution or spend, by every function in this package that generates - reading
 * (retrieval, search, mention suggestions) never calls this, since guardrail 4 keeps
 * those alive on purpose (docs/design/DECISIONS.md, H1). */
export async function requireAiEnabled(db: Db, universeId: string): Promise<void> {
	const [row] = await db
		.select({ aiEnabled: universe.aiEnabled })
		.from(universe)
		.where(eq(universe.id, universeId))
		.limit(1);
	if (!row) throw new Error(`no universe row for id "${universeId}"`);
	if (!row.aiEnabled) throw new AiDisabledError(universeId);
}

// `proposal.evidence`'s relation paths carry `relation_type.key` values, not labels
// (decision L1, #195) - this reads back exactly what candidates.ts wrote in, for
// reject-signal.ts's `resemblance` to compare against a live candidate's own evidence.
function extractRelationKeys(evidence: unknown): string[] {
	if (!Array.isArray(evidence)) return [];
	const keys: string[] = [];
	for (const item of evidence) {
		if (!item || typeof item !== 'object' || !('kind' in item) || item.kind !== 'relation') {
			continue;
		}
		if (!('path' in item) || !Array.isArray(item.path)) continue;
		for (const step of item.path) {
			if (typeof step === 'string') keys.push(step);
		}
	}
	return keys;
}

export interface PlanPropagationInput {
	db: Db;
	userId: string;
	universeId: string;
	editedEntityId: string;
	editedEntityName: string;
	oldBody: string;
	newBody: string;
	triggerRevisionId?: string | null;
	/** Base cap before issue #56's "too much" adjustment (decision C3 amendment,
	 * SPEC.md §5.1). Three states, not two: `undefined` means the caller has not read a
	 * universe setting at all and falls back to `DEFAULT_CAP` (mainly a test/tooling
	 * convenience - `canon-save.ts`'s real caller always passes one explicitly);
	 * `null` is the GM's own explicit "no limit" and skips capping entirely, never
	 * `DEFAULT_CAP`; a number is the universe's own setting, applied as-is before
	 * `effectiveCap`'s "too much" tightening. */
	cap?: number | null;
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
	embeddingMatches?: EmbeddingMatch[];
	/** SPEC.md §17 rule two (issue #123): the interface locale of whoever made this edit -
	 * the plan's summary and every per-candidate rationale are written in this, recorded
	 * onto every proposal in the plan (`proposal.locale`) so accept rate can be read per
	 * locale (issue #128). Never the language of the edit itself, which stays on
	 * `entity.language` and drives rule three instead (`generatePlanDiffs`). */
	locale: Locale;
	requestId?: string;
	/** The saved revision, which the account's movements group a save by. */
	saveId?: string | undefined;
}

export interface PlanPropagationResult {
	plan: ProposalPlanRow;
	proposals: ProposalRow[];
	diff: FactChange[];
}

/** The claims between the two entries, as the planner reads them: "A employs B". */
function directTies(graph: CandidateGraph, editedId: string, otherId: string): string[] {
	const name = (id: string) => graph.entities.find((e) => e.id === id)!.name;
	const ties = graph.relations
		.filter(
			(r) =>
				(r.fromId === editedId && r.toId === otherId) ||
				(r.fromId === otherId && r.toId === editedId)
		)
		.map(
			(r) =>
				`${name(r.fromId)} ${r.key.replaceAll('_', ' ')} ${name(r.toId)}${r.ended ? ' (ended)' : ''}`
		);
	return [...new Set(ties)];
}

/** Fallback only for a caller that passes no `cap` at all (`input.cap === undefined`) -
 * `canon-save.ts`'s real caller always reads `universe.propagation_cap` and passes it,
 * so this exists for direct callers (tests, future tooling) rather than production
 * traffic. Kept in sync with that column's own default by hand, same 25, same
 * arithmetic: see `packages/db/src/schema/universe.ts`'s column comment for the
 * credit math this number is derived from. */
export const DEFAULT_CAP = 25;

/** SPEC.md §5.1 steps 1-3: semantic diff, candidate set, readable plan. Charges
 * `propagate.plan` once (issue #52's cheap model) and nothing else - the per-entry
 * `propagate.diff` charge only happens once the GM asks for diffs via
 * `generatePlanDiffs`. Returns `null` when the edit produced no semantic change at all
 * (e.g. a whitespace-only save): there is nothing to plan, and nothing is charged. */
export async function planPropagation(
	input: PlanPropagationInput
): Promise<PlanPropagationResult | null> {
	await requireAiEnabled(input.db, input.universeId);

	const diff = semanticDiff(input.oldBody, input.newBody);
	if (diff.length === 0) return null;

	const graph = await loadNeighbourhood(
		input.db,
		input.universeId,
		input.editedEntityId,
		freshStatements(diff)
	);
	const pool = buildCandidatePool(graph, input.editedEntityId, diff, {
		...(input.embeddingMatches !== undefined ? { embeddingMatches: input.embeddingMatches } : {})
	});

	const rejectedRows = await rejectedProposalsFor(input.db, input.universeId);
	const history: RejectionRecord[] = rejectedRows
		.filter((row): row is typeof row & { targetEntityId: string } => row.targetEntityId !== null)
		.map((row) => ({
			targetEntityId: row.targetEntityId,
			relationKeys: extractRelationKeys(row.evidence),
			reason: row.reason
		}));

	const ranked = scoreCandidates(pool, history);
	const baseCap = input.cap === undefined ? DEFAULT_CAP : input.cap;
	const cap = effectiveCap(
		baseCap,
		rejectedRows.slice(0, 20).map((row) => row.reason)
	);
	// `cap === null` is decision C3's "no limit": every ranked candidate survives, not a
	// slice bounded by some very large number standing in for infinity.
	const capped = cap === null ? ranked : ranked.slice(0, cap);

	const entityById = new Map(graph.entities.map((e) => [e.id, e]));
	const cheapModel = routeModel(
		await resolveModel(input.db, 'cheap'),
		input.modelFactory,
		input.gateway
	);

	const planRationale = await writePlanRationale({
		db: input.db,
		userId: input.userId,
		universeId: input.universeId,
		saveId: input.saveId,
		editedEntityName: input.editedEntityName,
		editedEntityAliases: entityById.get(input.editedEntityId)?.aliases ?? [],
		diff,
		candidates: capped.map((c) => {
			const { name, aliases, body } = entityById.get(c.entityId)!;
			const ties = directTies(graph, input.editedEntityId, c.entityId);
			return { entityId: c.entityId, name, aliases, body, ties };
		}),
		model: cheapModel,
		locale: input.locale,
		...(input.requestId !== undefined ? { requestId: input.requestId } : {})
	});

	const rationaleById = new Map(planRationale.candidates.map((c) => [c.entityId, c.rationale]));
	// Only the entries the plan picked (ranking.ts's doc comment) reach it, maybe none.
	const survivors = capped.filter((c) => rationaleById.has(c.entityId));

	const diffPrice = await priceForUser(
		input.db,
		input.userId,
		'propagate.diff',
		(await resolveModel(input.db, 'premium')).provider
	);
	// Issue #508: what the surviving candidates are worth at `propagate.diff`'s price, and
	// only that. `writePlanRationale`'s own `propagate.plan` charge used to be added in here
	// too, which made one column a sum of money already spent and money not yet spent: it
	// could never reach zero as the GM worked through the plan, and #489's plan screen had to
	// stop reading it and derive both figures live to say anything true. That charge is
	// recorded where every charge is, in `model_call` (SPEC.md §11.5).
	const estimatedCredits = survivors.length * diffPrice.credits;

	const { plan, proposals } = await createProposalPlan(input.db, {
		universeId: input.universeId,
		trigger: 'save',
		triggerEntityId: input.editedEntityId,
		triggerRevisionId: input.triggerRevisionId ?? null,
		summary: planRationale.summary,
		candidateCap: baseCap,
		estimatedCredits,
		locale: input.locale,
		candidates: survivors.map((c, index) => ({
			kind: 'update' as const,
			targetEntityId: c.entityId,
			rationale: rationaleById.get(c.entityId) ?? '',
			evidence: c.evidence,
			rank: index
		}))
	});

	return { plan, proposals, diff };
}

function hasNoDiffYet(patch: unknown): boolean {
	return (
		typeof patch === 'object' &&
		patch !== null &&
		!Array.isArray(patch) &&
		Object.keys(patch).length === 0
	);
}

export interface GeneratePlanDiffsInput {
	db: Db;
	userId: string;
	universeId: string;
	planId: string;
	editedEntityId: string;
	editedEntityName: string;
	/** The same edit that produced the plan - every per-entry diff explains itself against
	 * the same "what changed" text (SPEC.md §5.1 step 4). */
	diff: FactChange[];
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
	/** SPEC.md §17 rule two (issue #123): the interface locale of whoever made the
	 * original edit - each diff's `patch.summary` is written in this. */
	locale: Locale;
	requestId?: string;
	/** Draft only these: a button that states a price drafts exactly what it listed. All of the
	 * plan's undrafted entries when left out. */
	proposalIds?: ReadonlySet<string>;
}

export interface GeneratePlanDiffsResult {
	plan: ProposalPlanRow;
	written: ProposalRow[];
	/** LOR-1972: the entries left undrafted because they are too long to send. */
	tooLong: string[];
}

/** SPEC.md §5.1 step 4: one diff per surviving entry, from the premium model (issue #52).
 * Only touches proposals still pending with no diff yet - re-running after a partial
 * failure never re-charges an entry that already has one. Marks the plan `spent` once
 * every surviving candidate has a diff. */
export async function generatePlanDiffs(
	input: GeneratePlanDiffsInput
): Promise<GeneratePlanDiffsResult> {
	await requireAiEnabled(input.db, input.universeId);

	const all = await listProposalsForPlan(input.db, input.universeId, input.planId);
	const open = all.filter((p) => p.outcome === 'pending' && hasNoDiffYet(p.patch));
	const undiffed = input.proposalIds ? open.filter((p) => input.proposalIds!.has(p.id)) : open;

	const premiumModel = routeModel(
		await resolveModel(input.db, 'premium'),
		input.modelFactory,
		input.gateway
	);

	// SPEC.md §17 rule three: the edited/triggering entity's own recorded language and
	// current body, fetched once - `canonLanguageFor`'s last fallback before English, for
	// a target entity whose own language and body are both unknown.
	const [editedEntityRow] = await input.db
		.select()
		.from(entity)
		.where(eq(entity.id, input.editedEntityId))
		.limit(1);

	// Several saves can be drafted together, and a sentence added open in one can be under a
	// secret by the next: the open writer is given only what the entry says openly now.
	const words = (text: string) => stripMentionSyntax(text).replace(/\s+/g, ' ').trim();
	const openNow = new Set(openSentences(editedEntityRow?.body ?? '').map(words));
	const current = input.diff.filter(
		(change) =>
			// A picture is no sentence of the world: a model told of one invents what it shows.
			plainWords(change.statement) !== '' &&
			(change.hidden || change.kind === 'removed' || openNow.has(words(change.statement)))
	);

	// LOR-1979: everything a GM-only entry says is a secret.
	const diff =
		editedEntityRow?.visibility === 'gm_only'
			? current.map((change) => ({ ...change, hidden: true }))
			: current;

	// The relation evidence a plan stores was found over every claim; the writer of open text is
	// told only of a path the open ones make.
	const reach = graphNeighbors(
		{ entities: [], relations: await openLinks(input.db, input.universeId, input.editedEntityId) },
		input.editedEntityId,
		2
	);

	const written: ProposalRow[] = [];
	const tooLong: string[] = [];
	for (const candidate of undiffed) {
		if (candidate.kind !== 'update' || !candidate.targetEntityId) continue;

		const [entityRow] = await input.db
			.select()
			.from(entity)
			.where(eq(entity.id, candidate.targetEntityId))
			.limit(1);
		if (!entityRow) continue;
		if (entityRow.body.length > MAX_ENTRY_BODY_CHARS) {
			tooLong.push(entityRow.name);
			continue;
		}

		const contentLanguage = canonLanguageFor({
			targetLanguage: entityRow.language,
			targetBody: entityRow.body,
			triggerLanguage: editedEntityRow?.language ?? null,
			triggerBody: editedEntityRow?.body ?? null
		});

		const evidence = Array.isArray(candidate.evidence)
			? (candidate.evidence as CandidateEvidence[])
			: [];
		const path = reach.get(candidate.targetEntityId);
		const result = await writeEntityDiff({
			db: input.db,
			userId: input.userId,
			universeId: input.universeId,
			targetEntityName: entityRow.name,
			targetEntityBody: entityRow.body,
			evidence,
			openRelations: path
				? [
						{
							kind: 'relation',
							hops: path.hops,
							path: path.path,
							...(path.read ? { read: true } : {})
						}
					]
				: [],
			editedEntityName: input.editedEntityName,
			diff,
			model: premiumModel,
			locale: input.locale,
			contentLanguage,
			...(input.requestId !== undefined ? { requestId: input.requestId } : {})
		});

		// Nothing to say for this entry: no card to reject. The call costs what it did when it
		// left an empty one.
		// Two drafts of one candidate at once: whichever ends second finds it drafted or gone,
		// and goes on with the rest of its batch.
		try {
			if (words(result.patch.after) === words(entityRow.body)) {
				await dropCandidateFromPlan(input.db, {
					universeId: input.universeId,
					proposalId: candidate.id,
					discard: true
				});
				continue;
			}
			const updated = await recordProposalDiff(input.db, {
				proposalId: candidate.id,
				patch: result.patch,
				provider: result.provider,
				modelId: result.modelId,
				credits: result.credits
			});
			written.push(updated);
		} catch (err) {
			if (!(err instanceof ProposalNotFoundError || err instanceof ProposalHasDiffError)) {
				throw err;
			}
		}
	}

	// A plan with entries left to draft stays open for them.
	const plan =
		undiffed.length < open.length || tooLong.length > 0
			? (await getProposalPlan(input.db, input.universeId, input.planId))!
			: await setProposalPlanStatus(input.db, input.planId, 'spent');
	return { plan, written, tooLong };
}
