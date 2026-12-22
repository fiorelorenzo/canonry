/**
 * LOR-1317 and LOR-1257 through the routes the editor posts to: what a pause answers with no
 * model, that the model is asked only with `LIVE_CHIPS` set and the operation priced, and that a
 * new name becomes an entry only through the click's own draft and its accept.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, lockDerivation, rejectProposal, type Db } from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	modelCall,
	operationPrice,
	proposal,
	relationType,
	universe,
	user
} from '@canonry/db/schema';
import { clearPriceCache } from '@canonry/ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as CopilotServer from '#lib/server/copilot.ts';
import type * as RuntimeEnv from '#lib/server/runtime-env.ts';
import type { PauseLine } from '#lib/pause.ts';
import { POST as pause } from './pause/+server.js';
import { POST as create } from './pause/entry/+server.js';

const env = vi.hoisted(() => ({ LIVE_CHIPS: undefined as string | undefined }));
const model = vi.hoisted(() => ({ calls: 0, prompt: '' }));

vi.mock('#lib/server/runtime-env.ts', async (actual) => {
	const real = await actual<typeof RuntimeEnv>();
	return {
		env: new Proxy(real.env, {
			get: (target, key) => (key === 'LIVE_CHIPS' ? env.LIVE_CHIPS : Reflect.get(target, key))
		})
	};
});
vi.mock('#lib/server/copilot.ts', async (original) => ({
	...(await original<typeof CopilotServer>()),
	modelFactory: () =>
		new MockLanguageModelV4({
			doGenerate: async (options) => {
				model.calls += 1;
				model.prompt = JSON.stringify(options.prompt);
				return {
					content: [
						{
							type: 'text' as const,
							text: JSON.stringify({ claims: [], names: [{ name: 'Borin', kind: 'character' }] })
						}
					],
					finishReason: { unified: 'stop' as const, raw: undefined },
					usage: {
						inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
						outputTokens: { total: 1, text: 1, reasoning: 0 }
					},
					warnings: []
				};
			}
		})
}));

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

describe('the paragraph the GM paused on', () => {
	let db: Db;
	const userId = `pause-${randomUUID()}`;
	let universeId: string;
	const slug = `pause-${randomUUID().slice(0, 8)}`;
	const paragraph = 'We met Borin where Aldric used to drink.';

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Pause', slug, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		const [aldric] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric',
				slug: 'aldric'
			})
			.returning();
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.session,
			name: 'Session 4',
			slug: 'session-4',
			sessionOrdinal: 4
		});
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			name: 'Harbour',
			slug: 'harbour'
		});
		const [status] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(eq(relationType.key, 'status'));
		await db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			await tx.insert(claim).values({
				universeId,
				subjectEntityId: aldric!.id,
				predicateId: status!.id,
				objectLiteral: { value: 'dead' },
				sourceKind: 'gm',
				authorKind: 'human',
				validFrom: 2
			});
		});
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	function event<T>(body: unknown): T {
		return {
			params: { universe: slug, slug: 'harbour' },
			locals: { user: { id: userId }, locale: 'en' },
			request: new Request('http://localhost/pause', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		} as unknown as T;
	}

	async function paused(sent = paragraph): Promise<PauseLine[]> {
		const response = await pause(
			event<Parameters<typeof pause>[0]>({
				paragraph: sent,
				entries: ['aldric'],
				names: ['Borin', 'Corvin']
			})
		);
		return (await response.text())
			.split('\n')
			.filter(Boolean)
			.map((line) => JSON.parse(line) as PauseLine);
	}

	const rules = {
		type: 'rules',
		ended: [{ name: 'Aldric', value: 'dead', since: 2, quote: null }],
		rejected: []
	};

	it('answers what needs no model, and asks none with LIVE_CHIPS off', async () => {
		env.LIVE_CHIPS = undefined;
		expect(await paused()).toEqual([rules]);
		expect(model.calls).toBe(0);
	});

	it('drops the reading of an unpriced operation before the model is called', async () => {
		env.LIVE_CHIPS = '1';
		const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await paused()).toEqual([rules]);
		expect(model.calls).toBe(0);
		expect(errors.mock.calls.flat().join(' ')).toContain('reading.pause');
		errors.mockRestore();
	});

	it('streams what the model reads once priced, and writes nothing but the call', async () => {
		env.LIVE_CHIPS = '1';
		await db
			.insert(operationPrice)
			.values({ operation: 'reading.pause', label: 'test', credits: 0, kind: 'reading' });
		clearPriceCache();
		try {
			const lines = await paused();
			expect(lines).toEqual([
				rules,
				{
					type: 'reading',
					claims: [],
					names: [{ name: 'Borin', kind: 'character', quote: paragraph }]
				}
			]);
			expect(await db.select().from(proposal).where(eq(proposal.universeId, universeId))).toEqual(
				[]
			);
			expect(
				await db.select().from(modelCall).where(eq(modelCall.universeId, universeId))
			).toMatchObject([{ operation: 'reading.pause' }]);
		} finally {
			await db.delete(operationPrice).where(eq(operationPrice.operation, 'reading.pause'));
			clearPriceCache();
		}
	});

	async function priced<T>(run: () => Promise<T>): Promise<T> {
		await db
			.insert(operationPrice)
			.values({ operation: 'reading.pause', label: 'test', credits: 0, kind: 'reading' });
		clearPriceCache();
		try {
			return await run();
		} finally {
			await db.delete(operationPrice).where(eq(operationPrice.operation, 'reading.pause'));
			clearPriceCache();
		}
	}

	it('never gives the model what a hidden block holds', async () => {
		env.LIVE_CHIPS = '1';
		await priced(() => paused(`We met Borin.\n:::secret\nThe well is poisoned.\n:::`));
		expect(model.prompt).toContain('We met Borin.');
		expect(model.prompt).not.toContain('poisoned');
	});

	it('stops asking the model for a GM who pauses too often, and keeps the rest', async () => {
		env.LIVE_CHIPS = '1';
		model.calls = 0;
		const last = await priced(async () => {
			for (let i = 0; i < 12; i += 1) await paused();
			return paused();
		});
		expect(model.calls).toBeGreaterThan(0);
		expect(model.calls).toBeLessThanOrEqual(10);
		expect(last).toEqual([rules]);
	});

	it('leaves the model out of a world with generation off', async () => {
		env.LIVE_CHIPS = '1';
		model.calls = 0;
		await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, universeId));
		try {
			expect(await paused()).toEqual([rules]);
			expect(model.calls).toBe(0);
		} finally {
			await db.update(universe).set({ aiEnabled: true }).where(eq(universe.id, universeId));
		}
	});

	it('files a draft for the one name clicked, which its accept makes the entry', async () => {
		env.LIVE_CHIPS = undefined;
		const before = await db.select().from(entity).where(eq(entity.universeId, universeId));
		const response = await create(
			event<Parameters<typeof create>[0]>({ name: 'Borin', kind: 'character', sentence: paragraph })
		);
		const { proposalId } = (await response.json()) as { proposalId: string };

		// Filed, not made: the accept is the click's own second step.
		expect(await db.select().from(entity).where(eq(entity.universeId, universeId))).toHaveLength(
			before.length
		);
		const [row] = await db.select().from(proposal).where(eq(proposal.id, proposalId));
		expect(row).toMatchObject({
			outcome: 'pending',
			kind: 'draft_entity',
			patch: { name: 'Borin', type: 'character', body: paragraph }
		});

		await rejectProposal(db, { universeId, proposalId, reason: null, decidedBy: userId });
		expect((await paused())[0]).toMatchObject({ rejected: ['Borin'] });
	});

	it('refuses a name its sentence does not hold', async () => {
		await expect(
			create(
				event<Parameters<typeof create>[0]>({
					name: 'Nobody',
					kind: 'character',
					sentence: paragraph
				})
			)
		).rejects.toMatchObject({ status: 400 });
	});
});
