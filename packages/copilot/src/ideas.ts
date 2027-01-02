/**
 * LOR-2278: one offer under a drafted entry, pressed: one or two sentences that are openly new.
 * They wait on the card until the GM takes them (guardrail 1), and are written by a model that
 * reads the draft and the world's open sentences alone (guardrail 6).
 */
import { resolveModel, withQuota } from '@canonry/ai';
import {
	addDraftIdea,
	draftIdeas,
	getProposal,
	keepPatch,
	ProposalAlreadyDecidedError,
	ProposalNotFoundError,
	readEntityCreatePatch,
	type Db,
	type IdeaAspect
} from '@canonry/db';
import { detectLanguage, LOCALE_NAMES, stripSecretsForPlayers, type Locale } from '@canonry/lang';
import { generateObject } from 'ai';
import { z } from 'zod';
import { routeModel, type GatewayWrapper, type ModelFactory } from './models.js';
import { requireAiEnabled } from './propagate.js';
import { MATERIAL_RULE } from './speech.js';
import { takenNames, nameWords } from './taken-names.js';
import { worldSays } from './world-says.js';

const ASKED: Record<IdeaAspect, string> = {
	flaw: 'a flaw or a weak point of theirs, that a scene can turn on',
	want: 'what they want now, and what stands in the way',
	looks: 'how it looks, sounds or is made: what a player notices first',
	senses: 'what one hears, smells and feels there',
	passers: 'who passes through it, and what for: one new person or group',
	secret: 'a secret of it that the players do not know and could uncover',
	enemy: 'an enemy of theirs, new to the world, and what the quarrel is',
	symbol: 'their symbol or sign, and what people make of it',
	price: 'what using or owning it costs',
	witness: 'who was there and saw it: one new person or group',
	trace: 'what is left of it today, that the players can see or find'
};

export class IdeaRefusedError extends Error {
	constructor() {
		super('the idea said something kept from the players');
		this.name = 'IdeaRefusedError';
	}
}

export async function writeIdea(input: {
	db: Db;
	userId: string;
	universeId: string;
	proposalId: string;
	aspect: IdeaAspect;
	locale: Locale;
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
}): Promise<void> {
	const row = await getProposal(input.db, input.universeId, input.proposalId);
	if (!row || row.kind !== 'draft_entity') throw new ProposalNotFoundError(input.proposalId);
	if (row.outcome !== 'pending') {
		throw new ProposalAlreadyDecidedError(input.proposalId, row.outcome);
	}
	// A second press on the same offer finds it written and costs nothing.
	if (draftIdeas(row.patch).some((idea) => idea.aspect === input.aspect)) return;
	await requireAiEnabled(input.db, input.universeId);

	const { name, body: draft = '' } = readEntityCreatePatch(row.patch);
	// The open text alone: an idea paraphrasing a fenced sentence would say it in the open.
	const body = stripSecretsForPlayers(draft);
	const facts = await worldSays(input.db, input.universeId, [name!]);
	const language = detectLanguage(body) ?? input.locale;
	const taken = await takenNames(input.db, input.universeId, []);
	const model = routeModel(
		await resolveModel(input.db, 'premium'),
		input.modelFactory,
		input.gateway
	);
	const written = await withQuota(
		input.db,
		model.resolved,
		{
			userId: input.userId,
			universeId: input.universeId,
			agent: 'loremaster',
			operation: 'propagate.diff',
			// One offer of one draft is paid once, however many times it is pressed.
			idempotencyKey: `idea:${input.proposalId}:${input.aspect}`
		},
		// A refused idea throws in here, so its hold is released and nothing is charged.
		async () => {
			const result = await generateObject({
				model: model.languageModel,
				schema: z.object({ text: z.string().min(1).max(600) }),
				system:
					'You add one new idea to an entry of a tabletop game world: one or two sentences, ' +
					'in the voice of the world, concrete and particular enough that a game master can ' +
					'play it at once. Never what any of them would do (no routine, no chore, no ' +
					'generic habit), never "perhaps" or "may", nothing that contradicts what the world ' +
					'says, and no tie to a person or faction of the world the texts do not give it. A ' +
					'new person or group gets a name of its own, never one of these nor a part of ' +
					`one: ${[...taken.open].join(', ')}. Write in ` +
					`${LOCALE_NAMES[language]}. ` +
					MATERIAL_RULE,
				prompt:
					`Entry: ${name}\n${body}\n\nWhat the world says:\n` +
					`${facts.map((fact) => `- ${fact.statement}`).join('\n') || '(nothing else)'}\n\n` +
					`Write ${ASKED[input.aspect]}.`
			});
			const text = result.object.text.trim();
			// A name an earlier draft already used is not used again.
			if (nameWords(text).some((word) => taken.drafted.has(word))) throw new IdeaRefusedError();
			// A secret is stored under a fence whatever it says, so only open ideas are checked.
			if (input.aspect !== 'secret') {
				const checked = await keepPatch(input.db, {
					universeId: input.universeId,
					origin: row.origin,
					entryId: null,
					patch: { type: 'character', name, aliases: [], body: text },
					strictness: 'stated'
				});
				if ((checked as { body: string }).body !== text) throw new IdeaRefusedError();
			}
			return { text, usage: result.usage };
		},
		{
			extractUsage: (r) => ({
				inputTokens: r.usage.inputTokens ?? 0,
				outputTokens: r.usage.outputTokens ?? 0
			})
		}
	);
	await addDraftIdea(input.db, {
		universeId: input.universeId,
		proposalId: input.proposalId,
		aspect: input.aspect,
		text: written.text
	});
}
