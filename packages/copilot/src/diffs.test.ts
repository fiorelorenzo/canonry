import { semanticDiff } from './diff.js';
import { closeDb, eq, type Db } from '@canonry/db';
import { stripSecretsForPlayers } from '@canonry/lang';
import { modelCall } from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ResolvedModel } from '@canonry/ai';
import type { CandidateEvidence } from './candidates.js';
import { writeEntityDiff } from './diffs.js';
import type { RoutedModel } from './models.js';
import {
	insertHomebrewUniverse,
	insertUser,
	systemPromptOf,
	userPromptOf
} from './test-helpers.js';
import { openTestDb } from './test-db.js';

function usage(inputTotal: number, outputTotal: number) {
	return {
		inputTokens: {
			total: inputTotal,
			noCache: inputTotal,
			cacheRead: undefined,
			cacheWrite: undefined
		},
		outputTokens: { total: outputTotal, text: outputTotal, reasoning: undefined }
	};
}

function scriptedModel(object: unknown): LanguageModel {
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-premium',
		doGenerate: {
			content: [{ type: 'text', text: JSON.stringify(object) }],
			finishReason: { unified: 'stop', raw: undefined },
			usage: usage(200, 150),
			warnings: []
		}
	}) as unknown as LanguageModel;
}

/** Like `scriptedModel`, but hands the real call `options` to `capture` first - for
 * asserting on "the prompt actually sent" (SPEC.md §17, issues #123/#124) rather than
 * only on the object that comes back. */
function capturingScriptedModel(
	object: unknown,
	capture: (options: { prompt: Array<{ role: string; content: unknown }> }) => void
): LanguageModel {
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-premium',
		doGenerate: async (options) => {
			capture(options);
			return {
				content: [{ type: 'text', text: JSON.stringify(object) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: usage(200, 150),
				warnings: []
			};
		}
	}) as unknown as LanguageModel;
}

const RESOLVED: ResolvedModel = {
	purpose: 'premium',
	provider: 'test-provider',
	modelId: 'test-premium',
	params: { pricePerInputMTok: 5, pricePerOutputMTok: 15, currency: 'EUR' }
};

function routed(languageModel: LanguageModel): RoutedModel {
	return { languageModel, resolved: RESOLVED };
}

describe('writeEntityDiff', () => {
	let db: Db;

	beforeAll(() => {
		db = openTestDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('drafts a full new body, charges propagate.diff, and snapshots the current body as "before"', async () => {
		const owner = await insertUser(db);
		const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const currentBody = 'A merchant bank that lends at knife point.';
		const proposedBody = `${currentBody} It now employs a dismissed watch captain.`;

		const evidence: CandidateEvidence[] = [
			{ kind: 'relation', hops: 1, path: ['employs'] },
			{
				kind: 'mention',
				direction: 'forward',
				matchedText: 'The Ashen Ledger',
				sourceSentence: 'He now answers to [[The Ashen Ledger]].'
			}
		];

		const model = scriptedModel({
			summary: 'Notes that the Ledger now employs Aldric.',
			after: proposedBody
		});

		const result = await writeEntityDiff({
			db,
			userId: owner.id,
			universeId: universe.id,
			targetEntityName: 'The Ashen Ledger',
			targetEntityBody: currentBody,
			planRationale: 'They employ him.',
			evidence,
			editedEntityName: 'Aldric Vane',
			diff: [{ kind: 'added', statement: 'He now answers to [[The Ashen Ledger]].' }],
			model: routed(model),
			locale: 'en',
			contentLanguage: 'en'
		});

		expect(result.patch).toEqual({
			summary: 'Notes that the Ledger now employs Aldric.',
			before: currentBody,
			after: proposedBody
		});
		expect(result.provider).toBe('test-provider');
		expect(result.modelId).toBe('test-premium');
		expect(result.credits).toBeGreaterThan(0);

		const calls = await db
			.select()
			.from(modelCall)
			.where(eq(modelCall.operation, 'propagate.diff'));
		const matching = calls.filter((c) => c.userId === owner.id);
		expect(matching).toHaveLength(1);
		expect(matching[0]?.agent).toBe('propagate');
		expect(matching[0]?.inputTokens).toBe(200);
		expect(matching[0]?.outputTokens).toBe(150);
		// Real per-token euro cost, independent of the flat operation_price credit charge -
		// this is the margin question SPEC.md §15 answers from these two columns.
		expect(matching[0]?.costEur).toBeGreaterThan(0);
	});

	it("SPEC.md §17 rules two and three (issues #123/#124): an Italian locale produces an Italian summary while the drafted body stays in the target entry's English", async () => {
		const owner = await insertUser(db);
		const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const currentBody = 'A merchant bank that lends at knife point.';
		const proposedBody = `${currentBody} It now employs a dismissed watch captain.`;

		let captured: { prompt: Array<{ role: string; content: unknown }> } | undefined;
		const model = capturingScriptedModel(
			{ summary: "Annota che l'Ashen Ledger ora impiega Aldric.", after: proposedBody },
			(options) => {
				captured = options;
			}
		);

		const result = await writeEntityDiff({
			db,
			userId: owner.id,
			universeId: universe.id,
			targetEntityName: 'The Ashen Ledger',
			targetEntityBody: currentBody,
			planRationale: 'Lo assumono.',
			evidence: [{ kind: 'relation', hops: 1, path: ['employs'] }],
			editedEntityName: 'Aldric Vane',
			diff: [{ kind: 'added', statement: 'He now answers to [[The Ashen Ledger]].' }],
			model: routed(model),
			locale: 'it',
			contentLanguage: 'en'
		});

		const system = systemPromptOf(captured!);
		expect(system).toContain('Italiano');
		expect(system).toContain('locale "it"');
		expect(system).toContain('content language "en"');
		expect(system).toContain('never translate a proper noun');
		expect(system).toContain('never translate a quoted sentence');

		expect(result.patch).toEqual({
			summary: "Annota che l'Ashen Ledger ora impiega Aldric.",
			before: currentBody,
			after: proposedBody
		});
	});

	it("issue #197: an Italian-locale propagation prompt carries the shipped relation's Italian label, not its English key", async () => {
		const owner = await insertUser(db);
		const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const currentBody = 'A merchant bank that lends at knife point.';
		const proposedBody = `${currentBody} It now employs a dismissed watch captain.`;

		let captured: { prompt: Array<{ role: string; content: unknown }> } | undefined;
		const model = capturingScriptedModel(
			{ summary: "Annota che l'Ashen Ledger ora impiega Aldric.", after: proposedBody },
			(options) => {
				captured = options;
			}
		);

		await writeEntityDiff({
			db,
			userId: owner.id,
			universeId: universe.id,
			targetEntityName: 'The Ashen Ledger',
			targetEntityBody: currentBody,
			planRationale: 'Lo assumono.',
			// The shipped "employs" key - `writeEntityDiff` resolves it against the real
			// catalogue (seeded by migration, not this file's own fixture), so no
			// `insertRelationType` call is needed to prove the label it renders.
			evidence: [{ kind: 'relation', hops: 1, path: ['employs'] }],
			openRelations: [{ kind: 'relation', hops: 1, path: ['employs'] }],
			editedEntityName: 'Aldric Vane',
			diff: [{ kind: 'added', statement: 'He now answers to [[The Ashen Ledger]].' }],
			model: routed(model),
			locale: 'it',
			contentLanguage: 'en'
		});

		const user = userPromptOf(captured!);
		expect(user).toContain('relation path: impiega');
		expect(user).not.toContain('relation path: employs');
	});

	it("and the reverse: an English locale produces an English summary while the drafted body lands in the target entry's Italian", async () => {
		const owner = await insertUser(db);
		const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const currentBody = 'Una banca commerciale che presta a rischio di lama.';
		const proposedBody = `${currentBody} Ora impiega un capitano di guardia congedato.`;

		let captured: { prompt: Array<{ role: string; content: unknown }> } | undefined;
		const model = capturingScriptedModel(
			{ summary: 'Notes that the Ledger now employs Aldric.', after: proposedBody },
			(options) => {
				captured = options;
			}
		);

		const result = await writeEntityDiff({
			db,
			userId: owner.id,
			universeId: universe.id,
			targetEntityName: "L'Ashen Ledger",
			targetEntityBody: currentBody,
			planRationale: 'They employ him.',
			evidence: [{ kind: 'relation', hops: 1, path: ['employs'] }],
			editedEntityName: 'Aldric Vane',
			diff: [{ kind: 'added', statement: 'He now answers to [[The Ashen Ledger]].' }],
			model: routed(model),
			locale: 'en',
			contentLanguage: 'it'
		});

		const system = systemPromptOf(captured!);
		expect(system).toContain('locale "en"');
		expect(system).toContain('content language "it"');

		expect(result.patch).toEqual({
			summary: 'Notes that the Ledger now employs Aldric.',
			before: currentBody,
			after: proposedBody
		});
	});

	// LOR-1979, guardrail 6: the writer of open text is given no secret, in either language.
	it.each([
		['en', 'The Ledger pays Aldric Vane to look the other way.', 'He now walks with a limp.'],
		['it', 'La banca paga Aldric Vane perché non veda.', 'Ora zoppica.']
	])('keeps what a secret changed out of the open text (%s)', async (_lang, secret, open) => {
		const owner = await insertUser(db);
		const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const currentBody = 'A dismissed captain.\n\n:::gmnote\nPlay him tired.\n:::';
		const prompts: string[] = [];
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-premium',
			doGenerate: async (options) => {
				const prompt = userPromptOf(options);
				prompts.push(prompt);
				const object = prompt.includes(secret)
					? { summary: 'Secret.', addition: secret }
					: { summary: 'Open.', after: `A dismissed captain. ${open}\n\n<!-- kept 1 -->` };
				return {
					content: [{ type: 'text', text: JSON.stringify(object) }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: usage(200, 150),
					warnings: []
				};
			}
		}) as unknown as LanguageModel;

		const result = await writeEntityDiff({
			db,
			userId: owner.id,
			universeId: universe.id,
			targetEntityName: 'Aldric Vane',
			targetEntityBody: currentBody,
			planRationale: secret,
			evidence: [
				{ kind: 'relation', hops: 1, path: ['employs'] },
				{ kind: 'mention', direction: 'forward', matchedText: 'Aldric', sourceSentence: secret },
				{ kind: 'mention', direction: 'forward', matchedText: 'Aldric', sourceSentence: open }
			],
			editedEntityName: 'The Ashen Ledger',
			diff: [
				{ kind: 'added', statement: open },
				{ kind: 'added', statement: secret, hidden: true }
			],
			model: routed(model),
			locale: 'en',
			contentLanguage: 'en'
		});

		expect(prompts).toHaveLength(2);
		expect(prompts[0]).not.toContain(secret);
		// A path the plan found over every claim is not one the open claims make.
		expect(prompts[0]).not.toContain('relation path');
		expect(prompts[0]).not.toContain('Play him tired.');
		expect(stripSecretsForPlayers(result.patch.after)).toBe(`A dismissed captain. ${open}`);
		expect(result.patch.after).toContain(`:::secret\n${secret}\n:::`);
		expect(result.patch.after).toContain(':::gmnote\nPlay him tired.\n:::');
	});
});

describe('an edit that moves a truth into a secret', () => {
	it('gives the open writer no sentence that went away, however the secret words it', async () => {
		const db = openTestDb();
		const owner = await insertUser(db);
		const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const diff = semanticDiff(
			'Aldric Vane is paid by the Casa. He drinks alone.',
			'Aldric Vane is paid by the Watch. He drinks alone.\n\n:::secret\nIn truth the Casa has had him on its books since the winter.\n:::'
		);
		const prompts: string[] = [];
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-premium',
			doGenerate: async (options) => {
				prompts.push(userPromptOf(options));
				const object = { summary: 'None.', after: 'A town.', addition: '' };
				return {
					content: [{ type: 'text', text: JSON.stringify(object) }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: usage(10, 5),
					warnings: []
				};
			}
		}) as unknown as LanguageModel;

		await writeEntityDiff({
			db,
			userId: owner.id,
			universeId: universe.id,
			targetEntityName: 'Cairnmouth',
			targetEntityBody: 'A town.',
			planRationale: 'Named.',
			evidence: [],
			editedEntityName: 'Aldric Vane',
			diff,
			model: routed(model),
			locale: 'en',
			contentLanguage: 'en'
		});

		expect(prompts).toHaveLength(2);
		expect(prompts[0]).toContain('paid by the Watch');
		expect(prompts[0]).not.toContain('paid by the Casa');
		await closeDb(db);
	});
});
