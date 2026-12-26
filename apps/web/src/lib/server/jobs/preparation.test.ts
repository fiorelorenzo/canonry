/**
 * LOR-2014: one preparation job against a real database and a mock model. What the model is
 * given holds no secret, the preparation line pays and the balance does not, and the character it
 * drafts is a proposal that stands on a sentence of the place's entry and can be accepted.
 */
import { randomUUID } from 'node:crypto';
import {
	acceptProposal,
	claimPreparation,
	closeDb,
	createDb,
	declareSessionContext,
	eq,
	enqueuePreparation,
	getBalance,
	type Db
} from '@canonry/db';
import {
	claim,
	entity,
	modelConfig,
	proposal,
	relationType,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user,
	warmArtifact,
	warmJob
} from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { load } from '../../../routes/w/[universe]/table/+layout.server.js';
import { GET } from '../../../routes/w/[universe]/table/prepared/+server.js';
import { runPreparationJob } from './preparation.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('a preparation job', () => {
	let db: Db;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 4 });
		try {
			await db.insert(modelConfig).values({
				purpose: 'cheap',
				provider: 'test-provider',
				modelId: unique('test-cheap'),
				active: true,
				params: {}
			});
		} catch {
			// Another suite already provided one.
		}
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('briefs and drafts from what the table may show, on the preparation line alone', async () => {
		const [gm] = await db
			.insert(user)
			.values({ id: unique('gm'), name: 'GM', email: `${unique('gm')}@canonry.invalid` })
			.returning();
		const [world] = await db
			.insert(universe)
			.values({ name: 'Valdoria', slug: unique('v'), ownerUserId: gm!.id, kind: 'homebrew' })
			.returning();
		const make = async (
			name: string,
			kind: 'place' | 'character',
			body: string,
			visibility: 'gm_only' | 'revealable' = 'revealable'
		) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: world!.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique('e'),
					body,
					visibility
				})
				.returning();
			return row!;
		};
		const inn = await make('The Gilded Rat', 'place', 'An inn on the water. It never closes.');
		const barkeep = await make(
			'Wim',
			'character',
			'He keeps the bar.\n\n:::secret\nHe poisons the guild.\n:::'
		);
		const spy = await make('Ilse Vane', 'character', 'A spy.', 'gm_only');
		const [located] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(eq(relationType.label, 'located in'));
		for (const who of [barkeep, spy]) {
			await db.insert(claim).values({
				universeId: world!.id,
				predicateId: located!.id,
				subjectEntityId: who.id,
				objectEntityId: inn.id,
				sourceKind: 'gm',
				authorKind: 'human'
			});
		}
		const before = await getBalance(db, gm!.id);

		const prompts: string[] = [];
		const fake = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: async (options) => {
				const prompt = JSON.stringify(options.prompt);
				prompts.push(prompt);
				const object = JSON.stringify(options.responseFormat).includes('"aliases"')
					? { name: 'Old Tamsin', aliases: [], body: 'She mends nets by the door.' }
					: { brief: 'An inn that never closes.' };
				return {
					content: [{ type: 'text', text: JSON.stringify(object) }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: {
						inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
						outputTokens: { total: 1, text: 1, reasoning: undefined }
					},
					warnings: []
				};
			}
		});

		await db.delete(warmJob).where(eq(warmJob.universeId, world!.id));
		await enqueuePreparation(db, {
			universeId: world!.id,
			reason: 'declare',
			entityId: inn.id,
			locale: 'en'
		});
		const job = await claimPreparation(db, { leaseHolder: 'test', leaseMs: 60_000 });
		await runPreparationJob(db, { modelFactory: () => fake, gateway: (model) => model }, job!);

		// The place's brief and its character: the barkeep's entry holds a secret, the spy is the GM's.
		expect(prompts).toHaveLength(2);
		expect(prompts.join()).not.toMatch(/poisons|Ilse Vane|A spy/);
		const artifacts = await db
			.select()
			.from(warmArtifact)
			.where(eq(warmArtifact.universeId, world!.id));
		expect(artifacts.map((row) => [row.kind, row.subjectEntityId]).toSorted()).toEqual([
			['brief', inn.id],
			['npc_draft', inn.id]
		]);
		const after = await getBalance(db, gm!.id);
		expect([after.totalCredits, after.warmBudgetSpent]).toEqual([before.totalCredits, 2]);

		// The table screen learns that a character waits, and none of its words until asked.
		await declareSessionContext(db, { universeId: world!.id, placeEntityId: inn.id });
		const event = {
			params: { universe: world!.slug },
			locals: { user: { id: gm!.id }, locale: 'en' }
		} as never;
		const screen = JSON.stringify(await load(event));
		expect(screen).not.toMatch(/Old Tamsin|mends nets/);
		const asked = await GET(event);
		expect(await asked.json()).toMatchObject({ name: 'Old Tamsin', quote: 'An inn on the water.' });

		const [draft] = await db.select().from(proposal).where(eq(proposal.universeId, world!.id));
		expect(draft!.evidence).toEqual([
			{
				kind: 'entry_quote',
				entityId: inn.id,
				entityName: 'The Gilded Rat',
				quote: 'An inn on the water.'
			}
		]);
		const accepted = await acceptProposal(db, { proposalId: draft!.id, decidedBy: gm!.id });
		expect(accepted.appliedRevisionId).not.toBeNull();
	});
});
