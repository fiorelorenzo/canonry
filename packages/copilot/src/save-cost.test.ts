/**
 * LOR-1318: a save reads the entry's neighbourhood and not the world. The same entry, with the
 * same neighbours, costs the same queries and the same rows whether its world holds thirty
 * entries or three thousand.
 */
import { closeDb, createDb, saveEntityBody, type Db } from '@canonry/db';
import { claim, entity, entityKind, relationType } from '@canonry/db/schema';
import { and, eq, isNull } from '@canonry/db';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAudit } from './audit.js';
import type { ModelFactory } from './models.js';
import { planPropagation } from './propagate.js';
import { readEntry } from './reading.js';
import { insertHomebrewUniverse, insertModelConfig, userPromptOf } from './test-helpers.js';
import { openTestDb, TEST_DATABASE_URL } from './test-db.js';

const BEFORE = 'Founded long ago.';
const AFTER = 'Founded long ago. It is part of One now. Zed arrived.';

/** One answer every schema of the three engines can parse. */
function answerFor(prompt: string): string {
	const candidates = prompt.split('Candidate entries:\n')[1] ?? '';
	const reading = prompt.includes('The sentences to read:');
	return JSON.stringify({
		summary: 'A change.',
		first: '',
		second: '',
		disagree: false,
		topic: 'nothing',
		claims: reading
			? [
					{
						sentence: 1,
						quote: 'part of One',
						subject: '@self',
						predicate: 'part_of',
						object: 'One',
						holds: 'now'
					}
				]
			: [],
		names: [],
		affected: Array.from(candidates.matchAll(/^- ([0-9a-f-]{36}):/gm), (m) => ({
			entityId: m[1],
			because: 'c1',
			rationale: 'Named.'
		}))
	});
}

const fake = new MockLanguageModelV4({
	doGenerate: async (options) => ({
		content: [{ type: 'text', text: answerFor(userPromptOf(options)) }],
		finishReason: { unified: 'stop', raw: undefined },
		usage: {
			inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
			outputTokens: { total: 1, text: 1, reasoning: undefined }
		},
		warnings: []
	})
});
const factory: ModelFactory = () => fake;
const gateway = <T>(model: T) => model;

/** Counts every query `db` runs and every row it gets back, transactions included. */
function counting(db: Db): { queries: number; rows: number } {
	const stats = { queries: 0, rows: 0 };
	const count = async (pending: PromiseLike<unknown[]>) => {
		const rows = await pending;
		stats.queries++;
		stats.rows += rows.length;
		return rows;
	};
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const wrap = (client: any) => {
		const unsafe = client.unsafe.bind(client);
		client.unsafe = (...args: unknown[]) => {
			const pending = unsafe(...args);
			return {
				then: (resolve: never, reject: never) => count(pending).then(resolve, reject),
				values: () => count(pending.values())
			};
		};
		for (const method of ['begin', 'savepoint']) {
			const original = client[method]?.bind(client);
			if (!original) continue;
			client[method] = (run: (tx: unknown) => unknown) => original((tx: unknown) => run(wrap(tx)));
		}
		return client;
	};
	wrap(db.$client);
	return stats;
}

describe('the cost of a save', () => {
	let db: Db;

	beforeAll(async () => {
		db = openTestDb();
		for (const purpose of ['cheap', 'premium'] as const) {
			try {
				await insertModelConfig(db, purpose);
			} catch {
				// Another file's row serves.
			}
		}
	});

	afterAll(async () => {
		await closeDb(db);
	});

	/** A world of `size` entries, all but seven of them strangers to the one saved: allied among
	 * themselves and naming each other. */
	async function world(size: number) {
		const universe = await insertHomebrewUniverse(db);
		const [faction] = await db
			.select({ id: entityKind.id })
			.from(entityKind)
			.where(and(eq(entityKind.key, 'faction'), isNull(entityKind.universeId)));
		const predicate = async (key: string) =>
			(
				await db
					.select({ id: relationType.id })
					.from(relationType)
					.where(and(eq(relationType.key, key), isNull(relationType.universeId)))
			)[0]!.id;
		const names = [
			'Registro',
			'One',
			'Two',
			'Mentioner',
			'Zed',
			...Array.from({ length: size - 5 }, (_, i) => `Stranger ${i}`)
		];
		const rows = await db
			.insert(entity)
			.values(
				names.map((name, i) => ({
					universeId: universe.id,
					kindId: faction!.id,
					slug: `e${i}-${universe.id}`,
					name,
					body:
						name === 'Mentioner'
							? 'Debts are kept by the Registro.'
							: name.startsWith('Stranger')
								? `An ally of Stranger ${i % 40}.`
								: ''
				}))
			)
			.returning({ id: entity.id, name: entity.name });
		const id = new Map(rows.map((row) => [row.name, row.id]));
		const ally = await predicate('ally_of');
		const strangers = rows.filter((row) => row.name.startsWith('Stranger'));
		await db.insert(claim).values(
			[
				[id.get('Registro')!, id.get('One')!],
				[id.get('One')!, id.get('Two')!],
				...strangers.slice(1).map((row, i) => [strangers[i]!.id, row.id])
			].map(([from, to]) => ({
				universeId: universe.id,
				subjectEntityId: from!,
				predicateId: ally,
				objectEntityId: to!,
				sourceKind: 'gm' as const,
				authorKind: 'human' as const
			}))
		);
		await saveEntityBody(db, {
			universeId: universe.id,
			entityId: id.get('Registro')!,
			entityName: 'Registro',
			entityAliases: [],
			authorUserId: universe.ownerUserId,
			body: AFTER,
			current: { language: null, languageSource: 'detected' }
		});
		return { universe, entityId: id.get('Registro')! };
	}

	/** What the three model engines of a save's job read for it. */
	async function cost(size: number) {
		const { universe, entityId } = await world(size);
		const counted = createDb(TEST_DATABASE_URL, { max: 1 });
		const stats = counting(counted);
		const account = {
			db: counted,
			userId: universe.ownerUserId,
			universeId: universe.id,
			locale: 'en' as const,
			modelFactory: factory,
			gateway
		};
		const reading = await readEntry({ ...account, entityId });
		const plan = await planPropagation({
			...account,
			editedEntityId: entityId,
			editedEntityName: 'Registro',
			oldBody: BEFORE,
			newBody: AFTER
		});
		await runAudit({ ...account, editedEntityId: entityId, oldBody: BEFORE, newBody: AFTER });
		await closeDb(counted);
		return { reading, planned: plan!.proposals.length, ...stats };
	}

	it('is the neighbourhood, whatever the size of the world', async () => {
		// The first save of a process also reads the prices and models it then keeps.
		await cost(30);
		const small = await cost(30);
		const large = await cost(3000);

		expect(large.reading).toMatchObject({ status: 'applied', added: 1 });
		// One, Mentioner and Zed: Two is two claims away and says nothing of the entry.
		expect(large.planned).toBe(3);
		expect([large.queries, large.rows]).toEqual([small.queries, small.rows]);
		expect(large.rows).toBeLessThan(300);
	}, 60_000);
});
