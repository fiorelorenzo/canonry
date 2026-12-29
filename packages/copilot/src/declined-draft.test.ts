// LOR-1977: a writer with nothing to say for an entry leaves no card to reject.
import { closeDb, eq, type Db } from '@canonry/db';
import { entity, proposal } from '@canonry/db/schema';
import type { LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generatePlanDiffs, planPropagation } from './propagate.js';
import { insertEntity, insertHomebrewUniverse, insertUser, userPromptOf } from './test-helpers.js';
import { openTestDb } from './test-db.js';

const BODY = 'Keeps the harbour ledger. She owes Aldric Vane a favour.';

const prompts: string[] = [];

const model = new MockLanguageModelV4({
	provider: 'test',
	modelId: 'test-model',
	doGenerate: async (options) => {
		prompts.push(userPromptOf(options));
		const listed = userPromptOf(options).split('Candidate entries:\n')[1] ?? '';
		const object = {
			summary: 'Nothing to change.',
			after: BODY,
			affected: Array.from(listed.matchAll(/^- ([0-9a-f-]{36}):/gm), (m) => ({
				entityId: m[1],
				because: 'c1',
				rationale: 'Named.'
			}))
		};
		return {
			content: [{ type: 'text', text: JSON.stringify(object) }],
			finishReason: { unified: 'stop', raw: undefined },
			usage: {
				inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
				outputTokens: { total: 5, text: 5, reasoning: undefined }
			},
			warnings: []
		};
	}
}) as unknown as LanguageModel;

describe('a draft with nothing to say', () => {
	let db: Db;
	beforeAll(() => {
		db = openTestDb();
	});
	afterAll(async () => {
		await closeDb(db);
	});

	it('leaves no card', async () => {
		const owner = await insertUser(db);
		const world = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const aldric = await insertEntity(db, world.id, {
			type: 'character',
			name: 'Aldric Vane',
			body: 'Dismissed from the watch.'
		});
		await insertEntity(db, world.id, { type: 'character', name: 'Mother Sennah', body: BODY });
		const account = {
			db,
			userId: owner.id,
			universeId: world.id,
			locale: 'en' as const,
			modelFactory: () => model,
			gateway: (m: LanguageModel) => m
		};
		const plan = await planPropagation({
			...account,
			editedEntityId: aldric.id,
			editedEntityName: aldric.name,
			oldBody: aldric.body,
			newBody: `${aldric.body} He keeps a dog.`
		});
		const cards = () => db.select().from(proposal).where(eq(proposal.universeId, world.id));
		expect((await cards()).length).toBeGreaterThan(0);

		const drafted = await generatePlanDiffs({
			...account,
			planId: plan!.plan.id,
			editedEntityId: aldric.id,
			editedEntityName: aldric.name,
			diff: plan!.diff
		});

		expect(drafted.written).toEqual([]);
		expect(await cards()).toEqual([]);
	});

	it('gives the open writer nothing a later save has put under a secret', async () => {
		const owner = await insertUser(db);
		const world = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const aldric = await insertEntity(db, world.id, {
			type: 'character',
			name: 'Aldric Vane',
			body: 'Dismissed from the watch.'
		});
		await insertEntity(db, world.id, { type: 'character', name: 'Mother Sennah', body: BODY });
		const account = {
			db,
			userId: owner.id,
			universeId: world.id,
			locale: 'en' as const,
			modelFactory: () => model,
			gateway: (m: LanguageModel) => m
		};
		const plan = await planPropagation({
			...account,
			editedEntityId: aldric.id,
			editedEntityName: aldric.name,
			oldBody: aldric.body,
			newBody: `${aldric.body} He keeps a dog. He is paid by the Casa.`
		});
		// A second save, not one of those drafted, puts one of the two under a secret.
		await db
			.update(entity)
			.set({
				body: `${aldric.body} He keeps a dog.\n\n:::secret\nHe is paid by the Casa.\n:::`
			})
			.where(eq(entity.id, aldric.id));
		const at = prompts.length;

		await generatePlanDiffs({
			...account,
			planId: plan!.plan.id,
			editedEntityId: aldric.id,
			editedEntityName: aldric.name,
			diff: plan!.diff
		});

		const written = prompts.slice(at).join('\n');
		expect(written).toContain('He keeps a dog.');
		expect(written).not.toContain('paid by the Casa');
	});
});
