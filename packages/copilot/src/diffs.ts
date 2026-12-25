/**
 * The premium model's job in issue #52 and SPEC.md §5.1 step 4: "one diff per entry, each
 * showing the source sentence and the relation it travelled along." One `generateObject`
 * call per surviving candidate, charged as `propagate.diff` (already priced in
 * `operation_price`) - deliberately per entry rather than batched, so a GM who drops half
 * the plan (issue #50) only ever pays for the diffs actually written.
 */
import { generateObject } from 'ai';
import { withQuota, priceForUser } from '@canonry/ai';
import { z } from 'zod';
import { relationTypesForUniverse, type Db } from '@canonry/db';
import {
	maskSecretBlocks,
	openSentences,
	splitIntoSentences,
	withSecret,
	type KeptSentence,
	type Locale
} from '@canonry/lang';
import { MATERIAL_RULE, canonInstruction, speechInstruction } from './speech.js';
import type { CandidateEvidence } from './candidates.js';
import type { FactChange } from './diff.js';
import type { RoutedModel } from './models.js';
import { localizedRelationLabel, preferredRelationTypeByKey } from '@canonry/lang';

/** Shape of `proposal.patch` this package writes for an 'update' proposal - `proposals.ts`
 * in `@canonry/db` reads exactly these three fields when accepting one. `before` is a
 * snapshot for display (decision C4's diff view), not something accept re-derives, since
 * the entity may have moved on by the time a GM reviews it. */
export interface EntityUpdatePatch {
	summary: string;
	before: string;
	after: string;
	/** What was written under the entry's secrets, for the GM to open (LOR-1979). */
	kept?: KeptSentence[];
}

export interface WrittenDiff {
	patch: EntityUpdatePatch;
	provider: string;
	modelId: string;
	credits: number;
}

export interface WriteEntityDiffInput {
	db: Db;
	userId: string;
	universeId: string;
	targetEntityName: string;
	targetEntityBody: string;
	/** Why this candidate is on the plan at all (issue #50's per-candidate rationale). */
	planRationale: string;
	/** Guardrail 3's evidence: what this diff has to be able to point at. */
	evidence: CandidateEvidence[];
	/** The relation paths said in the open (`openLinks`). The writer of open text is told of no
	 * other, whatever `evidence` travelled along. */
	openRelations?: CandidateEvidence[];
	editedEntityName: string;
	diff: FactChange[];
	model: RoutedModel;
	/** SPEC.md §17 rule two (issue #123): the interface locale of whoever triggered this
	 * propagation - `patch.summary` ("the reason it exists") is written in this. */
	locale: Locale;
	/** SPEC.md §17 rule three (issue #124), via `@canonry/lang`'s `canonLanguageFor` -
	 * `patch.after` ("the drafted paragraph") is written in this instead, deliberately
	 * never `locale`: a proposal legitimately carries both languages at once. */
	contentLanguage: Locale;
	requestId?: string;
}

const diffSchema = z.object({
	summary: z.string().min(1),
	after: z.string().min(1)
});

const secretSchema = z.object({
	summary: z.string().min(1),
	/** The sentences to add under the entry's secrets, empty when there is nothing to add. */
	addition: z.string()
});

const OPEN_SYSTEM =
	'You are the Loremaster, drafting a proposed update to one wiki entry because a ' +
	"related entry just changed. Write the entry's full new body text, keeping " +
	'everything unrelated to this change untouched, and a one-line summary of what you ' +
	'changed and why. Only use facts the evidence below actually supports - never invent ' +
	'a detail the source sentence does not carry. The summary is addressed to the GM; ' +
	'the new body text is the entry itself - they are held to different language rules, ' +
	'stated separately below. ' +
	MATERIAL_RULE;

const SECRET_SYSTEM =
	'You are the Loremaster. A secret part of one wiki entry just changed, and you are ' +
	'drafting what a related entry should add to its own secrets, which only the GM reads. ' +
	'Write only the new sentences to add: never repeat what the entry already says, and never ' +
	'rewrite it. Only use facts the change and the evidence below actually support. Leave the ' +
	'addition empty when this entry has nothing to add. Also write a one-line summary for the ' +
	'GM of what you added and why. The two are held to different language rules, stated ' +
	'separately below. ' +
	MATERIAL_RULE;

/** A mark of a block that `maskSecretBlocks` took out, explained to the writer of open text. */
const KEPT_NOTE =
	'A line like <!-- kept 1 --> stands for a part of the entry you are not given: leave each ' +
	'such line where it is. ';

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
			return `${evidence.hops}-hop relation path: ${evidence.path.map(relationLabel).join(' -> ')}`;
		case 'mention':
			return `${evidence.direction} mention ("${evidence.matchedText}") in: "${evidence.sourceSentence}"`;
		case 'embedding':
			return `similar wording (similarity ${evidence.similarity.toFixed(2)}) in: "${evidence.sourceSentence}"`;
	}
}

/** issue #51: drafts one entry's full proposed new body. Guardrail 3 is enforced by what
 * the prompt is given, not by validating the response after the fact - the model only
 * ever sees the entity's real current body plus the evidence retrieval already found, so
 * it has nothing else to draw the new text from.
 *
 * LOR-1979, guardrail 6: the open text and the secrets are written apart. The writer of the
 * entry's text is given no fenced sentence, of the edit, of the entry or of the evidence, so it
 * cannot say one; what changed in a secret goes to a second writer, and whatever that one
 * answers is put in a secret block by this function, never by the model. */
export async function writeEntityDiff(input: WriteEntityDiffInput): Promise<WrittenDiff> {
	const openChanges = input.diff.filter((change) => !change.hidden);
	const secretChanges = input.diff.filter((change) => change.hidden);
	const asText = (changes: FactChange[]) =>
		changes.map((c) => `${c.kind}: ${c.statement}`).join('\n');
	// #197: `relationLabel` backs the interface-locale label for a shipped key, or the
	// authored label outright for a universe's own - see `describeEvidence`'s own comment.
	// `preferredRelationTypeByKey` resolves the ambiguity when a GM has reused a shipped
	// label for their own type (its key is then the same text, see that function's own
	// doc comment).
	const relationTypes = await relationTypesForUniverse(input.db, input.universeId);
	const relationTypesByKey = preferredRelationTypeByKey(relationTypes);
	const relationLabel = (key: string): string => {
		const type = relationTypesByKey.get(key);
		return type ? localizedRelationLabel(type, input.locale) : key;
	};
	const describe = (evidence: CandidateEvidence[]) =>
		evidence.map((e) => describeEvidence(e, relationLabel)).join('\n');
	// A quoted sentence is open only when it is one of the entry's open ones or one of the
	// open changes: anything else is left out rather than guessed at.
	const openText = new Set([
		...openSentences(input.targetEntityBody),
		...openChanges.map((change) => change.statement)
	]);
	const openEvidence = [
		...(input.openRelations ?? []),
		...input.evidence.filter((e) => e.kind !== 'relation' && openText.has(e.sourceSentence))
	];
	const mask = maskSecretBlocks(input.targetEntityBody);
	const languages = `${speechInstruction(input.locale)} ${canonInstruction(input.contentLanguage)}`;

	const draft = async () => {
		let after = input.targetEntityBody;
		const summaries: string[] = [];
		const kept: KeptSentence[] = [];
		let inputTokens = 0;
		let outputTokens = 0;
		const count = (usage: {
			inputTokens: number | undefined;
			outputTokens: number | undefined;
		}) => {
			inputTokens += usage.inputTokens ?? 0;
			outputTokens += usage.outputTokens ?? 0;
		};

		if (openChanges.length > 0 || secretChanges.length === 0) {
			const { object, usage } = await generateObject({
				model: input.model.languageModel,
				schema: diffSchema,
				system: OPEN_SYSTEM + (mask.masked === input.targetEntityBody ? '' : KEPT_NOTE) + languages,
				prompt:
					`Entry to update: ${input.targetEntityName}\n\n` +
					`Current body:\n${mask.masked}\n\n` +
					`Why this entry is affected:\n${describe(openEvidence)}\n\n` +
					`What changed on ${input.editedEntityName}:\n${asText(openChanges)}` +
					// The planner read the whole edit, so its words are left out beside a secret.
					(secretChanges.length === 0 ? `\n\nPlan rationale: ${input.planRationale}` : '')
			});
			count(usage);
			after = mask.restore(object.after);
			summaries.push(object.summary);
		}
		if (secretChanges.length > 0) {
			const { object, usage } = await generateObject({
				model: input.model.languageModel,
				schema: secretSchema,
				system: SECRET_SYSTEM + languages,
				prompt:
					`Entry: ${input.targetEntityName}\n\n` +
					`Its current body, secrets included:\n${after}\n\n` +
					`Why this entry is affected:\n${describe(input.evidence)}\n\n` +
					`What changed in the secrets of ${input.editedEntityName}:\n${asText(secretChanges)}` +
					(openChanges.length === 0 ? `\n\nPlan rationale: ${input.planRationale}` : '')
			});
			count(usage);
			const addition = object.addition.replace(/^[ \t]*:::.*$/gm, '');
			after = withSecret(after, [addition]);
			kept.push(...splitIntoSentences(addition).map((text) => ({ text, replaces: null })));
			summaries.push(object.summary);
		}
		return { after, kept, summary: summaries.join(' '), usage: { inputTokens, outputTokens } };
	};

	const [result, price] = await Promise.all([
		withQuota(
			input.db,
			input.model.resolved,
			{
				userId: input.userId,
				universeId: input.universeId,
				agent: 'propagate',
				operation: 'propagate.diff',
				...(input.requestId !== undefined
					? { requestId: input.requestId, idempotencyKey: input.requestId }
					: {})
			},
			draft,
			{ extractUsage: (r) => r.usage }
		),
		priceForUser(input.db, input.userId, 'propagate.diff', input.model.resolved.provider)
	]);

	return {
		patch: {
			summary: result.summary,
			before: input.targetEntityBody,
			after: result.after,
			...(result.kept.length > 0 ? { kept: result.kept } : {})
		},
		provider: input.model.resolved.provider,
		modelId: input.model.resolved.modelId,
		credits: price.credits
	};
}
