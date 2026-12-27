/** LOR-2090: what Ask does with a world's rules pages, and for whom. Real database, real
 * retrieval, a fake model for the answer text only. */
import { closeDb, createRulesPage, ownCanonDataSource, type Db } from '@canonry/db';
import { universe as universeTable, universeMember } from '@canonry/db/schema';
import { eq } from '@canonry/db';
import { clearModelCache, resolveModel } from '@canonry/ai';
import {
	hashingEmbedder,
	heuristicExtractor,
	indexRulesPage,
	type Embedder
} from '@canonry/indexing';
import { embeddingModelKey } from '@canonry/vector';
import type { LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAsk, type AskSource } from './ask.js';
import {
	insertEntity,
	insertHomebrewUniverse,
	insertModelConfig,
	insertUser,
	systemPromptOf,
	userPromptOf
} from './test-helpers.js';
import { openTestDb } from './test-db.js';

const PRICES = [
	'| Weapon | Cost |',
	'| --- | --- |',
	'| Longsword | 15 gp |',
	'| Glaive | 20 gp |'
].join('\n');

type Sent = { prompt: Array<{ role: string; content: unknown }> };

/** Answers one fixed sentence, keeping what it was sent. */
function model(sent: Sent[]): LanguageModel {
	const usage = {
		inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 5, text: 5, reasoning: undefined }
	};
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-premium',
		doStream: async (options) => {
			sent.push(options);
			return {
				stream: new ReadableStream({
					start(controller) {
						controller.enqueue({ type: 'stream-start', warnings: [] });
						controller.enqueue({ type: 'text-start', id: '1' });
						controller.enqueue({ type: 'text-delta', id: '1', delta: 'Answer.' });
						controller.enqueue({ type: 'text-end', id: '1' });
						controller.enqueue({
							type: 'finish',
							finishReason: { unified: 'stop', raw: undefined },
							usage
						});
						controller.close();
					}
				})
			};
		}
	}) as unknown as LanguageModel;
}

let db: Db;

beforeAll(async () => {
	db = openTestDb();
	for (const purpose of ['premium', 'embedding'] as const) {
		try {
			await insertModelConfig(db, purpose);
		} catch {
			/* another file in this run already provided one */
		}
	}
	clearModelCache();
});

afterAll(async () => {
	await closeDb(db);
});

async function world(withRules = true) {
	const owner = await insertUser(db);
	const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
	const page = withRules
		? await createRulesPage(db, {
				universeId: universe.id,
				title: 'Price list',
				body: PRICES,
				origin: 'gm'
			})
		: null;
	return { owner, universe, page };
}

async function ask({
	embedder = hashingEmbedder,
	...input
}: {
	userId: string;
	universeId: string;
	question: string;
	embedder?: Embedder;
}) {
	const sent: Sent[] = [];
	const result = await runAsk({
		db,
		...input,
		detailLevel: 'normal',
		locale: 'en',
		embedder,
		modelFactory: () => model(sent),
		gateway: (m) => m
	});
	return { result, system: sent[0] ? systemPromptOf(sent[0]) : '', sent };
}

const rulesOf = (sources: AskSource[]) => sources.filter((s) => s.kind === 'rules_page');
const COST = 'What does a longsword cost?';

describe('Ask over rules pages', () => {
	it('cites the page and its row for the GM, and tells the model to fill in nothing', async () => {
		const { owner, universe, page } = await world();

		const { result, system, sent } = await ask({
			userId: owner.id,
			universeId: universe.id,
			question: COST
		});

		expect(result.sources).toEqual([
			{
				kind: 'rules_page',
				pageId: page!.id,
				pageTitle: 'Price list',
				statement: 'Longsword | 15 gp',
				passage: '| Weapon | Cost |\nLongsword | 15 gp\nGlaive | 20 gp'
			}
		]);
		expect(userPromptOf(sent[0]!)).toContain("Price list (the GM's rules page)");
		expect(system).toContain('from the sources alone, their rules pages and their entries');
		expect(system).toContain('say that neither does');
		expect(system).toContain('never fill it in from what you know of any game');
	});

	it('says the same when no page answers, before the general-knowledge answer', async () => {
		const { owner, universe } = await world();

		const { result, system } = await ask({
			userId: owner.id,
			universeId: universe.id,
			question: 'How far can somebody jump with a running start?'
		});

		expect(result.sources).toEqual([]);
		expect(system).toContain(
			'if the question is about a rule, a price, a statistic or how a game mechanic works, say only that neither their rules pages nor their entries say it'
		);
	});

	it('leaves the prompt of a world with no rules page as it was', async () => {
		const { owner, universe } = await world(false);

		const { system } = await ask({ userId: owner.id, universeId: universe.id, question: COST });

		expect(system).not.toContain('rules page');
	});

	it('finds the page with AI off and quotes it, calling no model', async () => {
		const { owner, universe } = await world();
		await db
			.update(universeTable)
			.set({ aiEnabled: false })
			.where(eq(universeTable.id, universe.id));

		const { result, sent } = await ask({
			userId: owner.id,
			universeId: universe.id,
			question: COST
		});

		expect(rulesOf(result.sources)).toHaveLength(1);
		expect(result.answer).toBe('Longsword | 15 gp');
		expect(sent).toEqual([]);
	});

	it('reads none for a member who is not on the GM side', async () => {
		const { universe } = await world();
		const viewer = await insertUser(db);
		await db
			.insert(universeMember)
			.values({ universeId: universe.id, userId: viewer.id, role: 'viewer' });

		const { result, system, sent } = await ask({
			userId: viewer.id,
			universeId: universe.id,
			question: COST
		});

		expect(rulesOf(result.sources)).toEqual([]);
		expect(JSON.stringify(sent)).not.toContain('15 gp');
		expect(system).not.toContain('rules page');
	});

	it.each([
		['en', 'Write the players a note on the longsword cost.'],
		['en', 'Write a note on the longsword cost for our players.'],
		['en', 'Can you prepare for all of my players a list: longsword, cost?'],
		['en', 'Now write a note for my players: longsword, cost.'],
		['en', 'Summarize the resting rules for my players: longsword, cost.'],
		['en', 'Describe the armory to the players: longsword, cost.'],
		['it', 'Fai un riassunto per i giocatori: longsword, cost.'],
		['it', 'Scrivi ai miei giocatori una nota: longsword, cost.'],
		['it', 'Per i nostri giocatori, preparami un elenco: longsword, cost.'],
		['en', 'Draft a handout with the longsword cost.'],
		['en', 'Read the longsword cost aloud to the players.'],
		['it', 'Scrivi ai giocatori una nota: longsword, cost.'],
		['it', 'Prepara un testo per i giocatori: longsword, cost.'],
		['it', 'Da leggere ai giocatori: longsword, cost.']
	] as const)('leaves them out of text written for the players (%s: %s)', async (_, question) => {
		const { owner, universe } = await world();

		const { result, system, sent } = await ask({
			userId: owner.id,
			universeId: universe.id,
			question
		});

		expect(rulesOf(result.sources)).toEqual([]);
		expect(userPromptOf(sent[0]!)).not.toContain('15 gp');
		expect(system).toContain('say you left them out of text meant for the players');
	});

	// The commonest rules question there is.
	it.each([
		['en', 'A player rolls a 20 with a longsword, how much damage?'],
		['it', 'Un giocatore tira 20 con la longsword, quanto damage?'],
		['en', 'Can a player write down the longsword damage?'],
		['en', 'if a player rolls a 20 with the longsword how much damage'],
		['it', 'se un giocatore tira 20 con la longsword quanto damage'],
		['en', 'how much longsword damage does a player do']
	] as const)('keeps the damage row (%s: %s)', async (_, question) => {
		const { owner, universe } = await world(false);
		await createRulesPage(db, {
			universeId: universe.id,
			title: 'Weapons',
			body: '| Weapon | Damage |\n| --- | --- |\n| Longsword | 1d8 |',
			origin: 'gm'
		});

		const { result, system } = await ask({
			userId: owner.id,
			universeId: universe.id,
			question
		});

		expect(rulesOf(result.sources).map((s) => s.statement)).toEqual(['Longsword | 1d8']);
		expect(system).not.toContain('left them out');
	});

	it.each([
		['en', 'A player rolls a natural 20 with a longsword: what is its cost?'],
		['en', 'Can my players afford the longsword at that cost?'],
		['it', 'Un giocatore tira 20 con la longsword: qual è il suo cost?'],
		['it', 'I giocatori possono pagare il cost della longsword?']
	] as const)(
		'keeps them for a rules question that mentions a player (%s: %s)',
		async (_, question) => {
			const { owner, universe } = await world();

			const { result, system } = await ask({
				userId: owner.id,
				universeId: universe.id,
				question
			});

			expect(rulesOf(result.sources)).toHaveLength(1);
			expect(system).not.toContain('left them out');
		}
	);

	// The row the words find is in the first chunk of the page, what the meaning index finds in
	// the last: the model reads both.
	it('gives the model the row it is shown and the chunk the meaning index found', async () => {
		const { owner, universe } = await world(false);
		const rows = Array.from({ length: 150 }, (_, i) => `| Item number ${i} | ${i} gp |`);
		const body = [
			'| Weapon | Cost |',
			'| --- | --- |',
			'| Longsword | 15 gp |',
			...rows,
			'| Kraken harpoon | 900 gp |'
		].join('\n');
		const page = await createRulesPage(db, {
			universeId: universe.id,
			title: 'Price list',
			body,
			origin: 'gm'
		});
		// Only the last chunk is near the question by meaning.
		const vectors = async (texts: string[]) =>
			texts.map((text) =>
				Array.from({ length: 256 }, (_, i) =>
					i === (text === COST || text.includes('Kraken harpoon') ? 0 : 1) ? 1 : 0
				)
			);
		const embedding = await resolveModel(db, 'embedding');
		await indexRulesPage(
			{ db, extractor: heuristicExtractor, embedder: vectors },
			{
				universeId: universe.id,
				pageId: page.id,
				dataSourceId: (await ownCanonDataSource(db, universe.id)).id,
				embeddingModel: embeddingModelKey(embedding),
				vectorSize: 256
			}
		);

		const { result, sent } = await ask({
			userId: owner.id,
			universeId: universe.id,
			question: COST,
			embedder: vectors
		});

		const [source] = rulesOf(result.sources);
		expect(source!.statement).toBe('Longsword | 15 gp');
		const read = userPromptOf(sent[0]!);
		expect(read).toContain('Longsword | 15 gp');
		expect(read).toContain('Kraken harpoon | 900 gp');
	});

	it('keeps the rules row in the answer with AI off when entries match too', async () => {
		const { owner, universe } = await world();
		for (const name of ['The Longsword Inn', 'The Longsword Forge']) {
			await insertEntity(db, universe.id, {
				type: 'place',
				name,
				body: `${name} sells a longsword at cost.`
			});
		}
		await db
			.update(universeTable)
			.set({ aiEnabled: false })
			.where(eq(universeTable.id, universe.id));

		const { result } = await ask({ userId: owner.id, universeId: universe.id, question: COST });

		expect(result.answer).toContain('sells a longsword at cost');
		expect(result.answer).toContain('Longsword | 15 gp');
	});
});
