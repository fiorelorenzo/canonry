/**
 * LOR-1972, LOR-1985 and LOR-2285, through the exported `POST` with a mock model: an answer is
 * free and kept once whenever its reader leaves, at any balance, and questions are quietly
 * bounded.
 */
import { randomUUID } from 'node:crypto';
import {
	and,
	closeDb,
	createDb,
	deleteKeptConversation,
	eq,
	getBalance,
	getKeptConversation,
	type Db
} from '@canonry/db';
import {
	creditHold,
	creditTransaction,
	keptAnswer,
	modelCall,
	universe,
	universeMember,
	user,
	userBilling
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AskResult } from '@canonry/copilot';
import { MAX_QUESTION_CHARS } from '#lib/bounds.ts';
import { keepTurn } from '#lib/server/ask/keep-turn.ts';
import { POST } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

/** How the mocked model ends its answer. */
const ending = vi.hoisted(() => ({ finish: 'stop' as 'stop' | 'length', fails: false }));

/** A model that streams three words, slowly enough for a reader to leave between them. */
vi.mock('#lib/server/copilot.ts', async (importOriginal) => {
	const { MockLanguageModelV4 } = await import('ai/test');
	const { simulateReadableStream } = await import('ai');
	const usage = {
		inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 3, text: 3, reasoning: undefined }
	};
	return {
		...(await importOriginal<typeof import('#lib/server/copilot.ts')>()),
		modelFactory: () =>
			new MockLanguageModelV4({
				doStream: async () => ({
					stream: simulateReadableStream({
						chunkDelayInMs: 20,
						chunks: [
							{ type: 'stream-start', warnings: [] },
							{ type: 'text-start', id: '1' },
							{ type: 'text-delta', id: '1', delta: 'The harbour ' },
							{ type: 'text-delta', id: '1', delta: 'master keeps ' },
							{ type: 'text-delta', id: '1', delta: 'them.' },
							{ type: 'text-end', id: '1' },
							ending.fails
								? { type: 'error', error: new Error('the provider is down') }
								: {
										type: 'finish',
										finishReason: { unified: ending.finish, raw: undefined },
										usage
									}
						]
					})
				})
			})
	};
});

describe('what an Ask costs: nothing (LOR-1972, LOR-2285)', () => {
	let db: Db;
	const userIds: string[] = [];

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 2 });
	});

	afterAll(async () => {
		for (const id of userIds) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	async function world(credits: number) {
		const id = `ask-charge-${randomUUID().slice(0, 8)}`;
		userIds.push(id);
		await db
			.insert(user)
			.values({ id, name: 'Ask Charge', email: `${id}@canonry.invalid`, emailVerified: true });
		await getBalance(db, id);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: credits, purchasedCredits: 0 })
			.where(eq(userBilling.userId, id));
		const slug = `${id}-world`;
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: id, name: 'Charged', slug, kind: 'homebrew' })
			.returning({ id: universe.id });
		await db.insert(universeMember).values({ universeId: row!.id, userId: id, role: 'owner' });

		const ask = (body: Record<string, unknown>) =>
			POST({
				request: new Request(`http://localhost/w/${slug}/ask`, {
					method: 'POST',
					body: JSON.stringify(body)
				}),
				params: { universe: slug },
				locals: { user: { id }, locale: 'en' }
			} as unknown as Parameters<typeof POST>[0]) as Promise<Response>;
		return {
			userId: id,
			universeId: row!.id,
			ask,
			balance: async () => (await getBalance(db, id)).totalCredits,
			spends: () => db.select().from(creditTransaction).where(eq(creditTransaction.userId, id)),
			kept: () =>
				db
					.select()
					.from(keptAnswer)
					.where(eq(keptAnswer.universeId, row!.id))
					.orderBy(keptAnswer.keptAt)
		};
	}

	/** Waits for work the request left running. */
	async function eventually<T>(read: () => Promise<T[]>): Promise<T[]> {
		for (let i = 0; i < 200; i += 1) {
			const rows = await read();
			if (rows.length > 0) return rows;
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		return read();
	}

	const QUESTION = 'Who keeps the harbour ledgers?';
	const ANSWER = 'The harbour master keeps them.';

	/** Reads until the stream has said `until`, then walks away. */
	async function leave(response: Response, until: string): Promise<void> {
		const reader = response.body!.getReader();
		let seen = '';
		while (!seen.includes(until)) {
			const { value, done } = await reader.read();
			if (done) break;
			seen += new TextDecoder().decode(value);
		}
		await reader.cancel();
	}

	const done = (stream: string) =>
		JSON.parse(/event: done\ndata: (.*)/.exec(stream)![1]!) as {
			conversationId: string;
			exchangeId: string;
		};

	it.each([
		['before any of the answer', ''],
		['as its last words arrive', 'them.'],
		['once it is done', 'event: done']
	])('keeps one free answer when the reader leaves %s', async (_when, until) => {
		const gm = await world(10);
		const conversationId = randomUUID();
		await leave(
			await gm.ask({ question: QUESTION, conversationId, askedFromPath: '/w/charged' }),
			until
		);

		const kept = await eventually(gm.kept);
		expect(kept).toHaveLength(1);
		expect(kept[0]).toMatchObject({ conversationId, askedFromPath: '/w/charged', answer: ANSWER });
		expect(await gm.balance()).toBe(10);
		expect(await gm.spends()).toEqual([]);
		expect(await db.select().from(creditHold).where(eq(creditHold.userId, gm.userId))).toEqual([]);
	});

	it('says which record it kept, and keeps a follow-up in the same conversation', async () => {
		const gm = await world(10);
		const first = done(await (await gm.ask({ question: QUESTION })).text());
		const second = done(
			await (await gm.ask({ question: 'And before?', conversationId: first.conversationId })).text()
		);

		const kept = await gm.kept();
		expect(kept.map((row) => [row.id, row.conversationId])).toEqual([
			[first.exchangeId, first.conversationId],
			[second.exchangeId, first.conversationId]
		]);
		expect(await gm.balance()).toBe(10);
	});

	it('leaves deleted a conversation that goes while a follow-up is answered', async () => {
		const gm = await world(10);
		const { conversationId } = done(await (await gm.ask({ question: QUESTION })).text());
		const reader = (await gm.ask({ question: 'And before?', conversationId })).body!.getReader();
		await reader.read();
		await deleteKeptConversation(db, {
			conversationId,
			universeId: gm.universeId,
			keptBy: gm.userId
		});
		let rest = '';
		for (let next = await reader.read(); !next.done; next = await reader.read()) {
			rest += new TextDecoder().decode(next.value);
		}

		expect(done(rest).exchangeId).toBeNull();
		expect(await gm.kept()).toEqual([]);
		expect(await gm.balance()).toBe(10);
	});

	it('keeps that an answer was cut off', async () => {
		const gm = await world(10);
		ending.finish = 'length';
		try {
			await (await gm.ask({ question: QUESTION })).text();
		} finally {
			ending.finish = 'stop';
		}
		expect(await gm.kept()).toMatchObject([{ truncated: true, lostProposals: 0 }]);
	});

	// #535: a stored citation is the sentence, not the chunk it came out of.
	it('keeps a citation of an outside page as its one sentence', async () => {
		const gm = await world(10);
		const conversationId = randomUUID();
		await keepTurn(
			db,
			{
				universe: { id: gm.universeId, aiEnabled: true },
				userId: gm.userId,
				question: QUESTION,
				detailLevel: 'normal',
				locale: 'en',
				askedFromPath: '/w/charged',
				conversationId,
				followUp: false
			},
			{
				answer: ANSWER,
				generated: false,
				loss: null,
				sources: [
					{
						kind: 'indexed',
						dataSourceId: null,
						pageTitle: 'Ashen Ledger',
						breadcrumb: 'Factions',
						url: 'https://example.invalid/ashen-ledger',
						text: 'The Ledger keeps the debts. It lends at knife point.',
						statement: 'The Ledger keeps the debts.',
						attribution: 'Example Compendium',
						licence: null,
						licenceUrl: null
					} as unknown as AskResult['sources'][number]
				]
			}
		);

		const kept = await getKeptConversation(db, {
			conversationId,
			universeId: gm.universeId,
			keptBy: gm.userId
		});
		expect(kept!.turns[0]!.sources.map((source) => source.statement)).toEqual([
			'The Ledger keeps the debts.'
		]);
	});

	it('neither charges nor keeps an answer that failed', async () => {
		const gm = await world(10);
		ending.fails = true;
		try {
			expect(await (await gm.ask({ question: QUESTION })).text()).toContain('event: error');
		} finally {
			ending.fails = false;
		}
		expect(await gm.kept()).toEqual([]);
		expect(await gm.balance()).toBe(10);
	});

	it('answers every one of parallel questions on a balance of zero', async () => {
		const gm = await world(0);
		const streams = await Promise.all(
			Array.from({ length: 4 }, async () => (await gm.ask({ question: QUESTION })).text())
		);

		expect(streams.filter((text) => text.includes('event: done'))).toHaveLength(4);
		expect(await gm.spends()).toEqual([]);
	});

	it('refuses the question past the hour’s sixty, saying when the next one opens', async () => {
		const gm = await world(0);
		await db.insert(modelCall).values(
			Array.from({ length: 60 }, () => ({
				userId: gm.userId,
				agent: 'loremaster' as const,
				operation: 'ask.answer',
				provider: 'test',
				modelId: 'test',
				costEur: 0,
				latencyMs: 0,
				createdAt: new Date(Date.now() - 45 * 60_000)
			}))
		);

		const stream = await (await gm.ask({ question: QUESTION })).text();

		expect(stream).toContain('answers again in 15 minutes');
		expect(stream).not.toContain('event: done');
	});

	it('refuses a question longer than a flat price buys, before any model runs', async () => {
		const gm = await world(10);
		const response = await gm.ask({ question: 'a'.repeat(MAX_QUESTION_CHARS + 1) });

		expect(await response.text()).toContain('8,000 characters');
		expect(await gm.balance()).toBe(10);
		const calls = await db
			.select()
			.from(modelCall)
			.where(and(eq(modelCall.userId, gm.userId), eq(modelCall.universeId, gm.universeId)));
		expect(calls).toEqual([]);
	});
});
