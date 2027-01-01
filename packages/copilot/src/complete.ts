/**
 * Complete (SPEC.md §5, issue #54): "an entry is thin -> proposes the missing fields with
 * evidence." A generation like any other (`entry.complete` is priced), so it lands in
 * `proposal` exactly like a propagation update - same `kind: 'update'`, same accept flow,
 * same instrumentation (SPEC.md §5's "one output shape").
 *
 * Evidence is gathered the same deterministic way propagation already trusts: graph
 * relations the entity participates in, plus every other entity's body that already
 * mentions this one (candidates.ts's own reverse-mention source) - what is already known
 * about a thin entry from the rest of the universe, not invented context. No retrieval
 * dependency: unlike Ask, a thin entry's missing content comes from its own graph
 * neighbourhood, which is already loaded for propagation and needs no index of vectors to
 * exist.
 */
import { resolveModel, withQuota, priceForUser } from '@canonry/ai';
import type { Db } from '@canonry/db';
import {
	and,
	createProposalPlan,
	eq,
	gt,
	loremasterVoiceClauseForUniverse,
	openLinks,
	recordProposalDiff,
	relationTypesForUniverse,
	setProposalPlanStatus
} from '@canonry/db';
import type { ProposalRow } from '@canonry/db';
import { entity, modelCall } from '@canonry/db/schema';
import {
	canonLanguageFor,
	fenceSafeSentences,
	MAX_ENTRY_BODY_CHARS,
	maskSecretBlocks,
	openSentences,
	splitIntoSentences,
	withSecret,
	type KeptSentence,
	type Locale
} from '@canonry/lang';
import { generateObject } from 'ai';
import { z } from 'zod';
import { mentionsIn } from './candidates.js';
import { semanticDiff } from './diff.js';
import type { CandidateEvidence, GraphEntity, GraphRelationEdge } from './candidates.js';
import { loadNeighbourhood } from './db-graph.js';
import { routeModel } from './models.js';
import type { GatewayWrapper, ModelFactory } from './models.js';
import { EntryTooLongError, requireAiEnabled } from './propagate.js';
import {
	MATERIAL_RULE,
	canonInstruction,
	loremasterVoiceInstruction,
	speechInstruction
} from './speech.js';
import { localizedRelationLabel, preferredRelationTypeByKey } from '@canonry/lang';

export interface CompleteEntryInput {
	db: Db;
	userId: string;
	universeId: string;
	entityId: string;
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
	/** SPEC.md §17 rule two (issue #123): the interface locale of whoever asked to
	 * complete this entry - `patch.summary` ("what you added and why") is written in
	 * this. */
	locale: Locale;
	requestId?: string;
}

export interface CompleteEntryResult {
	proposal: ProposalRow;
	evidence: CandidateEvidence[];
}

/** Every relation this entity is on either end of, as evidence for what the rest of the
 * universe already knows about it - the same shape `buildCandidatePool`'s relation source
 * uses, one hop, since a completion draws on direct facts rather than the wider 2-hop
 * impact radius propagation searches. `path` carries `relation_type.key` (decision L1,
 * #195), same as every other relation evidence path - identity, not the display word. */
function relationEvidence(entityId: string, relations: GraphRelationEdge[]): CandidateEvidence[] {
	return relations
		.filter((r) => !r.derived && (r.fromId === entityId || r.toId === entityId))
		.map((r) => ({ kind: 'relation' as const, hops: 1, path: [r.key] }));
}

/** Every sentence in every other entity's body that already names this one - the same
 * reverse-mention source candidates.ts documents as catching what a formal relation row
 * would miss. */
function mentionEvidence(target: GraphEntity, others: GraphEntity[]): CandidateEvidence[] {
	const evidence: CandidateEvidence[] = [];
	for (const other of others) {
		for (const sentence of fenceSafeSentences(other.body)) {
			const hit = mentionsIn(sentence, [target]);
			if (hit.length > 0) {
				evidence.push({
					kind: 'mention',
					direction: 'reverse',
					matchedText: hit[0]!.matchedText,
					sourceSentence: sentence
				});
			}
		}
	}
	return evidence;
}

// `evidence.path` is `relation_type.key` now, not the display label (decision L1, #195).
// This is model input, never shown to a GM directly, but SPEC.md §17 rule two still
// applies to it (#197): the copilot speaks the interface language in every prompt it
// builds, so `relationLabel` renders a shipped key in `input.locale`'s catalogue label
// and a universe's own key in whatever language its GM authored it in - never the raw
// key, which would read fine to nobody in particular.
function describeEvidence(
	evidence: CandidateEvidence,
	relationLabel: (key: string) => string
): string {
	switch (evidence.kind) {
		case 'relation':
			return `relation: ${evidence.path.map(relationLabel).join(' -> ')}`;
		case 'mention':
			return `mentioned elsewhere: "${evidence.sourceSentence}"`;
		case 'embedding':
			return `similar wording: "${evidence.sourceSentence}"`;
	}
}

const completeSchema = z.object({
	summary: z.string().min(1),
	after: z.string().min(1)
});

const secretSchema = z.object({
	summary: z.string().min(1),
	/** The sentences to add under the entry's secrets, empty when there is nothing to add. */
	addition: z.string()
});

const SYSTEM =
	'You are the Loremaster, filling in missing detail for a thin wiki entry in a ' +
	"tabletop RPG world. Write the entry's full new body text, keeping every existing " +
	'sentence unless it directly conflicts with the evidence, and a one-line summary of ' +
	'what you added and why. Only use facts the evidence below actually supports - never ' +
	'invent a detail no source carries. If the evidence is empty, make the smallest ' +
	'reasonable addition consistent with what is already written, or leave the body ' +
	'unchanged if nothing can be said with evidence. The summary is addressed to the ' +
	'GM; the new body text is the entry itself - different language rules apply to ' +
	'each, stated separately below. ' +
	MATERIAL_RULE;

const SECRET_SYSTEM =
	'You are the Loremaster. Some of what the rest of the world says about one entry is ' +
	'secret, and you are drafting what that entry should add to its own secrets, which only ' +
	'the GM reads. Write only the new sentences to add, from the secret evidence: never ' +
	'repeat what the entry already says, and never rewrite it. Leave the addition empty when ' +
	'there is nothing to add. Also write a one-line summary for the GM of what you added. The ' +
	'two are held to different language rules, stated separately below. ' +
	MATERIAL_RULE;

/** Drafts that find nothing an account gets for free in 24 hours. */
const FREE_EMPTY_COMPLETIONS = 5;

/** Whether this account's next completion is free if it finds nothing, from the calls recorded. */
export async function emptyCompletionIsFree(db: Db, userId: string): Promise<boolean> {
	const free = await db
		.select({ id: modelCall.id })
		.from(modelCall)
		.where(
			and(
				eq(modelCall.userId, userId),
				eq(modelCall.operation, 'entry.complete'),
				eq(modelCall.credits, 0),
				gt(modelCall.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000))
			)
		)
		.limit(FREE_EMPTY_COMPLETIONS);
	return free.length < FREE_EMPTY_COMPLETIONS;
}

/** SPEC.md §5, issue #54: drafts the missing content for a thin entry from what the rest
 * of the universe already says about it, and writes it as a normal pending `update`
 * proposal (`createProposalPlan` then `recordProposalDiff`, the same two-step write
 * propagation's own diff phase uses) so it goes through the identical accept flow and
 * instrumentation as any other proposal. Guardrail 3 is enforced by what the prompt is
 * given, not by validating the response after the fact, exactly like `writeEntityDiff`:
 * the model sees only the entity's current body plus the evidence gathered here. */
export async function completeEntry(input: CompleteEntryInput): Promise<CompleteEntryResult> {
	await requireAiEnabled(input.db, input.universeId);
	const emptyIsFree = await emptyCompletionIsFree(input.db, input.userId);

	const [graph, relationTypes, loremasterVoiceClause, gmOnlyRows, links] = await Promise.all([
		loadNeighbourhood(input.db, input.universeId, input.entityId),
		relationTypesForUniverse(input.db, input.universeId),
		// Issue #378, decision R3, amended by issue #451, decision U2: the resolved
		// clause of whatever row `universe.narration_style_id` points at, fetched here
		// rather than folded into `requireAiEnabled` above (which every other caller of
		// that function shares and has no use for this) - see `speech.ts`'s
		// `loremasterVoiceInstruction` for what it becomes below.
		loremasterVoiceClauseForUniverse(input.db, input.universeId),
		input.db
			.select({ id: entity.id })
			.from(entity)
			.where(and(eq(entity.universeId, input.universeId), eq(entity.visibility, 'gm_only'))),
		openLinks(input.db, input.universeId, input.entityId)
	]);
	const gmOnly = new Set(gmOnlyRows.map((row) => row.id));
	const target = graph.entities.find((e) => e.id === input.entityId);
	if (!target) throw new Error(`completeEntry: unknown entity "${input.entityId}"`);
	if (target.body.length > MAX_ENTRY_BODY_CHARS) throw new EntryTooLongError(target.name);
	// SPEC.md §17 rule three: no separate "triggering entry" exists for Complete (it is
	// invoked directly on one thin entry, not by another entity's edit) - the chain ends
	// at the target's own recorded language and body, English when even that is unknown,
	// deliberately never `input.locale`.
	const contentLanguage = canonLanguageFor({
		targetLanguage: target.language,
		targetBody: target.body
	});
	const others = graph.entities.filter((e) => e.id !== target.id);

	// #197: `relationTypesByKey` backs `relationLabel` below - the interface-locale label
	// for a shipped key, the authored label outright for a universe's own.
	// `preferredRelationTypeByKey` resolves the ambiguity when a GM has reused a shipped
	// label for their own type (its key is then the same text, see that function's own
	// doc comment).
	const relationTypesByKey = preferredRelationTypeByKey(relationTypes);
	const relationLabel = (key: string): string => {
		const type = relationTypesByKey.get(key);
		return type ? localizedRelationLabel(type, input.locale) : key;
	};

	const mentions = mentionEvidence(target, others);
	const evidence: CandidateEvidence[] = [
		...relationEvidence(target.id, graph.relations),
		...mentions
	];
	// LOR-1979, guardrail 6: a sentence another entry says openly is one players may be told;
	// what only its secrets say, or an entry for the GM alone, is not.
	const openElsewhere = new Set(
		others.flatMap((other) => openSentences(other.body, gmOnly.has(other.id)))
	);
	const isOpen = (item: CandidateEvidence) =>
		item.kind !== 'relation' && openElsewhere.has(item.sourceSentence);
	// A link is told to the writer of open text only when a claim says it in the open.
	const openEvidence = [...relationEvidence(target.id, links), ...mentions.filter(isOpen)];
	const secretEvidence = mentions.filter((item) => !isOpen(item));
	const describe = (items: CandidateEvidence[]) =>
		items.length > 0
			? items.map((e) => describeEvidence(e, relationLabel)).join('\n')
			: '(none found)';
	const mask = maskSecretBlocks(target.body);

	const premiumModel = routeModel(
		await resolveModel(input.db, 'premium'),
		input.modelFactory,
		input.gateway
	);
	// Issue #378, decision R3: beside `speechInstruction`, which governs the GM-addressed
	// summary - never folded into `canonInstruction`, whose span is the entry's own
	// third-person body, not the Loremaster talking. Positioned after every guardrail and
	// language rule above it, so an adversarial description can only ever colour tone. Empty
	// input contributes nothing.
	const languages =
		speechInstruction(input.locale) +
		loremasterVoiceInstruction(loremasterVoiceClause) +
		' ' +
		canonInstruction(contentLanguage);

	const draft = async () => {
		const first = await generateObject({
			model: premiumModel.languageModel,
			schema: completeSchema,
			system:
				SYSTEM +
				(mask.masked === target.body
					? ''
					: 'A line like <!-- kept 1 --> stands for a part of the entry you are not given: ' +
						'leave each such line where it is. ') +
				languages,
			prompt:
				`Entry to complete: ${target.name}\n\n` +
				`Current body:\n${mask.masked || '(empty)'}\n\n` +
				`What the rest of the universe already says about ${target.name}:\n${describe(openEvidence)}`
		});
		let after = mask.restore(first.object.after);
		const summaries = [first.object.summary];
		let kept: KeptSentence[] = [];
		let inputTokens = first.usage.inputTokens ?? 0;
		let outputTokens = first.usage.outputTokens ?? 0;
		// What only a secret says is written apart, and put in a secret block here.
		if (secretEvidence.length > 0) {
			const second = await generateObject({
				model: premiumModel.languageModel,
				schema: secretSchema,
				system: SECRET_SYSTEM + languages,
				prompt:
					`Entry: ${target.name}\n\n` +
					`Its current body, secrets included:\n${after}\n\n` +
					`Secret evidence about ${target.name}:\n${describe(secretEvidence)}`
			});
			const addition = second.object.addition.replace(/^[ \t]*:::.*$/gm, '');
			after = withSecret(after, [addition]);
			kept = splitIntoSentences(addition).map((text) => ({ text, replaces: null }));
			summaries.push(second.object.summary);
			inputTokens += second.usage.inputTokens ?? 0;
			outputTokens += second.usage.outputTokens ?? 0;
		}
		return { after, kept, summary: summaries.join(' '), usage: { inputTokens, outputTokens } };
	};

	const [result, price] = await Promise.all([
		withQuota(
			input.db,
			premiumModel.resolved,
			{
				userId: input.userId,
				universeId: input.universeId,
				agent: 'loremaster',
				operation: 'entry.complete',
				...(input.requestId !== undefined
					? { requestId: input.requestId, idempotencyKey: input.requestId }
					: {})
			},
			draft,
			// A draft that adds nothing is no completion: it is not charged for, up to a few a day.
			{
				extractUsage: (r) => r.usage,
				billable: (r) => !emptyIsFree || semanticDiff(target.body, r.after).length > 0
			}
		),
		priceForUser(input.db, input.userId, 'entry.complete', premiumModel.resolved.provider)
	]);

	const credits =
		!emptyIsFree || semanticDiff(target.body, result.after).length > 0 ? price.credits : 0;

	const { plan, proposals } = await createProposalPlan(input.db, {
		universeId: input.universeId,
		trigger: 'complete',
		triggerEntityId: target.id,
		summary: result.summary,
		candidateCap: 1,
		estimatedCredits: credits,
		locale: input.locale,
		candidates: [
			{
				kind: 'update',
				targetEntityId: target.id,
				rationale: result.summary,
				evidence,
				rank: 0
			}
		]
	});
	const candidate = proposals[0];
	if (!candidate) throw new Error('completeEntry: createProposalPlan returned no proposal');

	const proposal = await recordProposalDiff(input.db, {
		proposalId: candidate.id,
		patch: {
			summary: result.summary,
			before: target.body,
			after: result.after,
			...(result.kept.length > 0 ? { kept: result.kept } : {})
		},
		provider: premiumModel.resolved.provider,
		modelId: premiumModel.resolved.modelId,
		credits
	});

	// Issue #345: this plan's one diff exists the moment the line above returns, so the plan
	// is spent, exactly as a tool-filed plan is written. Left at
	// `ready` the plan page showed C3's checklist for a candidate that already had its prose,
	// so reviewing a completion meant clicking "Generate diffs" (advertising a second charge
	// it would not actually make, since `generatePlanDiffs` skips a candidate that has a
	// patch) before the queue would even render the diff.
	await setProposalPlanStatus(input.db, plan.id, 'spent');

	return { proposal, evidence };
}
