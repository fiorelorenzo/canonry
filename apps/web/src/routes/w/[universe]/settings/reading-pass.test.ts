/**
 * LOR-1303: entries saved while writing is off are not read yet, and switching it on queues one
 * pass that reads them. The real `actions.setAiEnabled` and page loads, with the queue's
 * scheduler captured: a test process runs no worker.
 */
import { randomUUID } from 'node:crypto';
import { readEntry } from '@canonry/copilot';
import { closeDb, createDb, entriesNotReadYet, eq, saveEntityBody, type Db } from '@canonry/db';
import {
	claim,
	entity,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ReadingPassInput } from '#lib/server/jobs/store.ts';
import { load as loadEntry } from '../e/[slug]/+page.server.js';
import { actions, load } from './loremaster/+page.server.js';

const scheduled: ReadingPassInput[] = [];
vi.mock('#lib/server/jobs/index.ts', () => ({
	scheduleReadingPass: (input: ReadingPassInput) => scheduled.push(input)
}));

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe('switching writing back on (LOR-1303)', () => {
	let db: Db;

	beforeAll(() => {
		db = createDb(DATABASE_URL, { max: 2 });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('says how many entries wait and what reading them costs, then reads them all', async () => {
		const [owner] = await db
			.insert(user)
			.values({ id: unique('gm'), name: 'GM', email: `${unique('gm')}@canonry.invalid` })
			.returning();
		const [world] = await db
			.insert(universe)
			.values({
				name: 'Valdoria',
				slug: unique('valdoria'),
				ownerUserId: owner!.id,
				kind: 'homebrew',
				aiEnabled: false
			})
			.returning();
		const entry = async (name: string, kind: string, body: string) => {
			const [row] = await db
				.insert(entity)
				.values({ universeId: world!.id, kindId: kind, name, slug: unique('entry') })
				.returning();
			await saveEntityBody(db, {
				universeId: world!.id,
				entityId: row!.id,
				entityName: name,
				entityAliases: [],
				authorUserId: owner!.id,
				body,
				current: { language: 'en', languageSource: 'detected' }
			});
			return row!;
		};
		await entry('The Watch', SHIPPED_ENTITY_KIND_ID.faction, '');
		const entries = [
			await entry('Aldric Vane', SHIPPED_ENTITY_KIND_ID.character, 'He joined the Watch.'),
			await entry('Mother Sennah', SHIPPED_ENTITY_KIND_ID.character, 'She joined the Watch.')
		];

		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: async () => ({
				content: [
					{
						type: 'text',
						text: JSON.stringify({
							claims: [
								{
									sentence: 1,
									quote: 'joined the Watch',
									subject: '@self',
									predicate: 'member_of',
									object: 'the Watch'
								}
							],
							names: []
						})
					}
				],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 1, text: 1, reasoning: undefined }
				},
				warnings: []
			})
		}) as unknown as LanguageModel;
		const read = (entityId: string) =>
			readEntry({
				db,
				userId: owner!.id,
				universeId: world!.id,
				entityId,
				locale: 'en',
				modelFactory: () => model,
				gateway: (m) => m
			});
		const ids = entries.map((row) => row.id);
		// What the save's job does with the switch off.
		for (const id of ids) expect(await read(id)).toEqual({ status: 'ai-disabled' });
		expect(await entriesNotReadYet(db, ids)).toEqual(new Set(ids));

		const locals = { user: { id: owner!.id }, locale: 'en' } as App.Locals;
		const params = { universe: world!.slug };
		const page = (await load({ params, locals } as Parameters<typeof load>[0])) as {
			notReadYet: number;
			readingCredits: number;
		};
		expect([page.notReadYet, page.readingCredits]).toEqual([2, 0]);

		// The mark on the entry is the GM's: a viewer is not told what has not been read.
		const [viewer] = await db
			.insert(user)
			.values({ id: unique('viewer'), name: 'V', email: `${unique('v')}@canonry.invalid` })
			.returning();
		await db
			.insert(universeMember)
			.values({ universeId: world!.id, userId: viewer!.id, role: 'viewer' });
		const marked = async (userId: string) =>
			(
				(await loadEntry({
					params: { universe: world!.slug, slug: entries[0]!.slug },
					locals: { user: { id: userId }, locale: 'en' } as App.Locals,
					url: new URL('http://localhost/')
				} as unknown as Parameters<typeof loadEntry>[0])) as { notReadYet: boolean }
			).notReadYet;
		expect([await marked(owner!.id), await marked(viewer!.id)]).toEqual([true, false]);

		const form = new FormData();
		form.set('enabled', 'true');
		await actions.setAiEnabled!({
			params,
			locals,
			request: new Request('http://localhost/w/x/settings', { method: 'POST', body: form })
		} as Parameters<NonNullable<typeof actions.setAiEnabled>>[0]);

		const queued = scheduled.flatMap((pass) => pass.entries);
		expect(queued.map((entry) => entry.entityId).sort()).toEqual([...ids].sort());
		for (const entry of queued) {
			expect(await read(entry.entityId)).toMatchObject({ status: 'applied', added: 1 });
		}
		expect(await entriesNotReadYet(db, ids)).toEqual(new Set());
		expect(await db.select().from(claim).where(eq(claim.universeId, world!.id))).toHaveLength(2);
	});
});
