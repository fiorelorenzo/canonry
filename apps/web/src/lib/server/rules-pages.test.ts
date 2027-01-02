/**
 * LOR-2090: a world's rules pages in the web app: in the Markdown archive, indexed by the sweep,
 * and cited in a kept conversation without a link. Real Postgres; only the configured embedding
 * model and its gateway are stood in for.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	createRulesPage,
	deleteRulesPage,
	eq,
	getKeptConversation,
	listConversationHeads,
	updateRulesPage,
	type Db
} from '@canonry/db';
import { lorePoint, universe, user } from '@canonry/db/schema';
import type * as Ai from '@canonry/ai';
import { embeddingDimensionsFor, type EmbeddingModelFactory } from '@canonry/indexing';
import { rulesPageUrl } from '@canonry/lang';
import type { EmbeddingModel } from 'ai';
import { MockEmbeddingModelV4 } from 'ai/test';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { toAskRowView } from '#lib/ask/history.ts';
import { keptSource, liveSource } from '#lib/ask/turns.ts';
import { keepTurn } from './ask/keep-turn.js';
import { streamUniverseExportZip } from './export.js';
import { createRulesIndexer } from './jobs/rules-index.js';

vi.mock('@canonry/ai', async (original) => ({
	...(await original<typeof Ai>()),
	resolveModel: async () => ({
		purpose: 'embedding',
		provider: 'alibaba',
		modelId: 'qwen3-embedding-4b',
		params: {}
	})
}));

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const embedding: EmbeddingModelFactory = (resolved) =>
	new MockEmbeddingModelV4({
		doEmbed: async (options) => ({
			embeddings: options.values.map(() =>
				Array.from(
					{ length: embeddingDimensionsFor(resolved.provider, resolved.modelId) },
					(_, i) => (i === 0 ? 1 : 0)
				)
			),
			usage: { tokens: 1 },
			warnings: []
		})
	}) as unknown as EmbeddingModel;

let db: Db;
const userId = `rules-web-${randomUUID()}`;
const worlds: string[] = [];

beforeAll(async () => {
	db = createDb(DATABASE_URL, { max: 2 });
	await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
});

afterAll(async () => {
	for (const id of worlds) await db.delete(universe).where(eq(universe.id, id));
	await db.delete(user).where(eq(user.id, userId));
	await closeDb(db);
});

async function world() {
	const slug = `rules-web-${randomUUID()}`;
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: userId, name: 'Rules', slug, kind: 'homebrew' })
		.returning();
	worlds.push(row!.id);
	const page = await createRulesPage(db, {
		universeId: row!.id,
		title: 'Prezzi: armi & armature',
		body: '| Spada | 15 mo |\n',
		origin: 'gm'
	});
	return { universe: row!, page };
}

describe('the Markdown archive', () => {
	it('holds each rules page as written, in its own folder, and says so', async () => {
		const { universe: here, page } = await world();

		const files = unzipSync(
			new Uint8Array(await new Response(streamUniverseExportZip(db, here)).arrayBuffer())
		);

		const name = `rules/prezzi-armi-armature-${page.id.slice(0, 8)}.md`;
		const text = new TextDecoder().decode(files[name]);
		expect(text).toContain('canonry: "rules_page"');
		expect(text).toContain('name: "Prezzi: armi & armature"');
		expect(text.endsWith(`---\n\n${page.body}`)).toBe(true);
		const readme = new TextDecoder().decode(files['README.md']);
		expect(readme).toContain('rules pages');
		expect(readme).not.toContain('There is no folder structure');
	});
});

describe('the index sweep', () => {
	it('indexes a page that is new or edited, once, with AI off too', async () => {
		const { universe: here, page } = await world();
		await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, here.id));
		const indexer = createRulesIndexer({
			db,
			embeddingModelFactory: embedding,
			only: [here.id]
		});
		const texts = async () =>
			(await db.select().from(lorePoint).where(eq(lorePoint.universeId, here.id))).map((point) => [
				point.url,
				point.text
			]);

		expect(await indexer.sweep()).toBe(1);
		expect(await indexer.sweep()).toBe(0);
		expect(await texts()).toEqual([[rulesPageUrl(page.id), 'Spada | 15 mo']]);

		await new Promise((resolve) => setTimeout(resolve, 5));
		await updateRulesPage(db, here.id, page.id, { title: page.title, body: '| Spada | 18 mo |' });
		expect(await indexer.sweep()).toBe(1);
		expect(await texts()).toEqual([[rulesPageUrl(page.id), 'Spada | 18 mo']]);
	});

	it('waits before it tries a page again that failed', async () => {
		const { universe: here } = await world();
		let calls = 0;
		let now = 0;
		const indexer = createRulesIndexer({
			db,
			only: [here.id],
			now: () => now,
			embeddingModelFactory: () => {
				calls++;
				throw new Error('gateway down');
			}
		});

		await indexer.sweep();
		await indexer.sweep();
		expect(calls).toBe(1);

		now = 61_000;
		await indexer.sweep();
		expect(calls).toBe(2);
	});
});

describe('a cited rules page', () => {
	it('opens its page, live and in the kept conversation, until the page is deleted', async () => {
		const { universe: here, page } = await world();
		const source = {
			kind: 'rules_page' as const,
			pageId: page.id,
			pageTitle: page.title,
			statement: 'Spada | 15 mo',
			passage: 'Spada | 15 mo'
		};

		await keepTurn(
			db,
			{
				universe: { id: here.id, aiEnabled: false },
				userId,
				question: 'spada',
				detailLevel: 'normal',
				locale: 'it',
				askedFromPath: `/w/${here.slug}`,
				conversationId: randomUUID(),
				followUp: false
			},
			{ answer: 'Spada | 15 mo', sources: [source], generated: false, loss: null }
		);
		const kept = async () => {
			const own = { universeId: here.id, keptBy: userId };
			const [head] = await listConversationHeads(db, own);
			const conversation = await getKeptConversation(db, {
				...own,
				conversationId: head!.conversationId
			});
			return keptSource(toAskRowView(conversation!.turns[0]!).sources[0]!, 0);
		};

		const linked = { name: page.title, url: null, slug: null, rulesPage: { id: page.id } };
		expect(liveSource(source, 0)).toMatchObject(linked);
		expect(await kept()).toMatchObject(linked);

		await deleteRulesPage(db, here.id, page.id);
		expect(await kept()).toMatchObject({ name: page.title, rulesPage: { id: null } });
	});
});
