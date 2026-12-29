import { closeDb, eq, type Db } from '@canonry/db';
import { modelCall } from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ResolvedModel } from '@canonry/ai';
import { semanticDiff } from './diff.js';
import type { RoutedModel } from './models.js';
import { writePlanRationale, type PlanCandidateInput } from './ranking.js';
import { MAX_EXCERPT_CHARS, MAX_PLAN_CANDIDATES } from './grounds.js';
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

const RESOLVED: ResolvedModel = {
	purpose: 'cheap',
	provider: 'test-provider',
	modelId: 'test-cheap',
	params: {}
};

function routed(languageModel: LanguageModel): RoutedModel {
	return { languageModel, resolved: RESOLVED };
}

function candidate(
	entityId: string,
	name: string,
	rest: Partial<PlanCandidateInput> = {}
): PlanCandidateInput {
	return { entityId, name, aliases: [], body: '', ties: [], ...rest };
}

const ISELDE = candidate('iselde-wrenn', 'Iselde Wrenn', {
	body: 'Harbour magistrate. She appointed Aldric Vane.'
});
const LEDGER = candidate('the-ashen-ledger', 'The Ashen Ledger', {
	body: 'A merchant bank.',
	ties: ['The Ashen Ledger employs Aldric Vane']
});

const pick = (entityId: string, because: string, rationale: string) => ({
	entityId,
	because,
	rationale
});

/** A planner that answers `object`, and keeps the prompt it was asked with. */
function planner(object: unknown, prompts: string[] = []): LanguageModel {
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async (options) => {
			prompts.push(userPromptOf(options));
			return {
				content: [{ type: 'text', text: JSON.stringify(object) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: usage(50, 20),
				warnings: []
			};
		}
	}) as unknown as LanguageModel;
}

describe('writePlanRationale', () => {
	let db: Db;

	beforeAll(() => {
		db = openTestDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function plan(
		model: LanguageModel,
		candidates: PlanCandidateInput[],
		diff = semanticDiff('', 'Iselde Wrenn is reviewing his appointment.'),
		locale: 'en' | 'it' = 'en'
	) {
		const owner = await insertUser(db);
		const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const result = await writePlanRationale({
			db,
			userId: owner.id,
			universeId: universe.id,
			editedEntityName: 'Aldric Vane',
			diff,
			candidates,
			model: routed(model),
			locale
		});
		const calls = await db.select().from(modelCall).where(eq(modelCall.userId, owner.id));
		return { result, calls };
	}

	it('returns an empty plan and charges nothing when there are no candidates', async () => {
		const { result, calls } = await plan(planner({}), []);

		expect(result.candidates).toEqual([]);
		expect(result.credits).toBe(0);
		expect(calls).toEqual([]);
	});

	it('writes a rationale per picked entry and charges propagate.plan through withQuota', async () => {
		const { result, calls } = await plan(
			planner({
				summary: 'This touches 2 entries.',
				affected: [
					pick('the-ashen-ledger', 'c1', 'They employ him.'),
					pick('iselde-wrenn', '[s1]', 'She appointed him.')
				]
			}),
			[ISELDE, LEDGER]
		);

		expect(result.summary).toBe('This touches 2 entries.');
		expect(result.candidates).toEqual([
			{ entityId: 'iselde-wrenn', rationale: 'She appointed him.' },
			{ entityId: 'the-ashen-ledger', rationale: 'They employ him.' }
		]);
		expect(result.credits).toBeGreaterThan(0);
		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject({
			operation: 'propagate.plan',
			agent: 'propagate',
			inputTokens: 50,
			outputTokens: 20
		});
	});

	it('asks about no entry that is only named in a part of a sentence that did not change', async () => {
		const prompts: string[] = [];
		const cairnmouth = candidate('cairnmouth', 'Cairnmouth', { body: 'A fishing town.' });
		const { result, calls } = await plan(
			planner({ summary: 'x', affected: [] }, prompts),
			[cairnmouth],
			semanticDiff(
				'He wears a violet cloak when he rides to Cairnmouth.',
				'He wears a green cloak when he rides to Cairnmouth.'
			)
		);

		expect(prompts).toEqual([]);
		expect(calls).toEqual([]);
		expect(result.summary).toBe('Aldric Vane changed; nothing else looks affected.');
	});

	it('shows each entry what of its own text speaks of the edit, and what is different', async () => {
		const prompts: string[] = [];
		const harbour = candidate('harbour', 'The Harbour', {
			body: 'Ships dock here. The watch captain, Vane, collects the toll.'
		});
		await plan(
			planner({ summary: 'x', affected: [] }, prompts),
			[harbour],
			semanticDiff('Aldric Vane collects the toll.', 'Aldric Brask collects the toll.')
		);

		expect(prompts[0]).toContain('The watch captain, Vane, collects the toll.');
		expect(prompts[0]).not.toContain('Ships dock here.');
		expect(prompts[0]).toContain('«Vane» became «Brask»');
	});

	// LOR-1978: the model words what a pick rests on as it likes; insisting on an id dropped
	// wanted entries and nothing else.
	it('keeps every pick, however it says what the pick rests on', async () => {
		const { result } = await plan(
			planner({
				summary: 'This touches 2 entries.',
				affected: [
					pick('the-ashen-ledger', 'tie', 'They employ him.'),
					pick('iselde-wrenn', 's1, s2', 'She appointed him.')
				]
			}),
			[ISELDE, LEDGER]
		);

		expect(result.candidates.map((c) => c.entityId)).toEqual(['iselde-wrenn', 'the-ashen-ledger']);
		expect(result.summary).toBe('This touches 2 entries.');
	});

	it('cuts a sentence with no end to the words around the name it was picked for', async () => {
		const prompts: string[] = [];
		const annals = candidate('annals', 'The Annals', {
			body: `${'year after year '.repeat(2000)}Aldric Vane held the gate ${'and on '.repeat(2000)}`
		});
		await plan(planner({ summary: 'x', affected: [] }, prompts), [annals]);

		expect(prompts[0]).toContain('Aldric Vane held the gate');
		expect(prompts[0]!.length).toBeLessThan(2 * MAX_EXCERPT_CHARS);
	});

	it('asks about the most tied entries only when too many are, and records the rest', async () => {
		const prompts: string[] = [];
		const named = Array.from({ length: MAX_PLAN_CANDIDATES + 4 }, (_, at) =>
			candidate(`e${at}`, `Entry ${at}`, { body: 'Aldric Vane was here.' })
		);
		// Listed last and tied by a claim as well: kept over the earlier ones.
		const employer = { ...LEDGER, body: 'Aldric Vane works for it.' };
		const { result } = await plan(
			planner({ summary: 'This touches 1 entry.', affected: [pick('e0', 's1', 'x')] }, prompts),
			[...named, employer]
		);

		expect(prompts[0]!.match(/^- /gm)).toHaveLength(MAX_PLAN_CANDIDATES);
		expect(prompts[0]).toContain('- the-ashen-ledger:');
		expect(prompts[0]).not.toContain(`- e${MAX_PLAN_CANDIDATES}:`);
		expect(result.summary).toBe(
			'This touches 1 entry. Entries that may be concerned and were not read: 5.'
		);
	});

	it('SPEC.md §17 rule two (issue #123): the prompt states the locale explicitly, and an Italian locale produces an Italian rationale from an English edit', async () => {
		let capturedSystem = '';
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: async (options) => {
				capturedSystem = systemPromptOf(options);
				const object = {
					summary: 'Questo cambiamento tocca una voce.',
					affected: [pick('iselde-wrenn', 'c1', 'Perché lei stessa lo ha nominato.')]
				};
				return {
					content: [{ type: 'text', text: JSON.stringify(object) }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: usage(50, 20),
					warnings: []
				};
			}
		}) as unknown as LanguageModel;

		const { result } = await plan(model, [ISELDE], undefined, 'it');

		expect(capturedSystem).toContain('Italiano');
		expect(capturedSystem).toContain('locale "it"');
		expect(capturedSystem).toContain('never translate a proper noun');
		expect(capturedSystem).toContain('never translate a quoted sentence');
		expect(result.summary).toBe('Questo cambiamento tocca una voce.');
		expect(result.candidates[0]).toEqual({
			entityId: 'iselde-wrenn',
			rationale: 'Perché lei stessa lo ha nominato.'
		});
	});

	it('the empty-shortlist fallback is locale-templated too - no model call, still Italian', async () => {
		const { result } = await plan(planner({}), [], [], 'it');

		expect(result.summary).toBe("Aldric Vane è cambiato; nient'altro sembra interessato.");
		expect(result.credits).toBe(0);
	});
});
