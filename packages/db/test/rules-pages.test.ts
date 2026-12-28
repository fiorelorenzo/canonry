/** LOR-2090: the store of rules pages: its queries, what the index owes, deletion, and that no
 * write of one touches canon. */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	createRulesPage,
	deleteRulesPage,
	deleteUniverse,
	findRulesPages,
	getRulesPage,
	hasRulesPages,
	keepRulesPage,
	listRulesPages,
	ownCanonDataSource,
	rulesPageHash,
	rulesPageList,
	rulesPagesToIndex,
	updateRulesPage,
	type Db
} from '../src/index.js';
import { lorePoint } from '../src/schema/vector.js';
import { rulesPage } from '../src/schema/rules-page.js';
import { expectConstraintViolation, insertHomebrewUniverse, testDb, unique } from './helpers.js';

const MODEL = 'test/rules';

let db: Db;

beforeAll(() => {
	db = testDb();
});

afterAll(async () => {
	await closeDb(db);
});

async function world() {
	return insertHomebrewUniverse(db);
}

/** A point of a page's text of `at`, as the indexer writes one. */
async function point(universeId: string, pageId: string, at: Date) {
	const source = await ownCanonDataSource(db, universeId);
	await db.insert(lorePoint).values({
		id: crypto.randomUUID(),
		embeddingModel: MODEL,
		universeId,
		dataSourceId: source.id,
		url: `canonry://rules/${pageId}`,
		pointKind: 'body',
		text: 'x',
		breadcrumb: 'x',
		pageTitle: 'x',
		pageUpdatedAt: at,
		indexedAt: at,
		sectionSummary: '',
		questions: [],
		excerptKeywords: [],
		embedding: [1, 0]
	});
}

const pointsOf = (universeId: string) =>
	db.$count(lorePoint, sql`${lorePoint.universeId} = ${universeId}`);

const owed = async (universeId: string) =>
	(await rulesPagesToIndex(db, MODEL, { limit: 100, only: [universeId] })).map((p) => p.id);

describe('rules pages', () => {
	it('keeps a page as written, lists by title and edits it within its own world only', async () => {
		const here = await world();
		const there = await world();
		const weapons = await createRulesPage(db, {
			universeId: here.id,
			title: 'Weapons',
			body: '| a | b |\n',
			origin: 'gm'
		});
		await createRulesPage(db, { universeId: here.id, title: 'Armour', body: '', origin: 'gm' });

		expect(weapons).toMatchObject({ body: '| a | b |\n', origin: 'gm', importHash: null });
		expect((await listRulesPages(db, here.id)).map((p) => p.title)).toEqual(['Armour', 'Weapons']);
		expect(await hasRulesPages(db, here.id)).toBe(true);
		expect(await hasRulesPages(db, there.id)).toBe(false);
		expect(await getRulesPage(db, there.id, weapons.id)).toBeNull();
		expect(await updateRulesPage(db, there.id, weapons.id, { title: 'x', body: 'y' })).toBeNull();
		expect(await deleteRulesPage(db, there.id, weapons.id)).toBe(false);

		const edited = await updateRulesPage(db, here.id, weapons.id, { title: 'Arms', body: 'y' });
		expect(edited).toMatchObject({ title: 'Arms', body: 'y' });
		expect(edited!.updatedAt.getTime()).toBeGreaterThanOrEqual(weapons.updatedAt.getTime());
	});

	it('records what an import wrote, so an edit can be told from it', async () => {
		const here = await world();
		const row = await createRulesPage(db, {
			universeId: here.id,
			title: 'Prices',
			body: 'Ale 2 cp',
			origin: 'import',
			sourceSystem: 'markdown',
			externalId: 'prices.md'
		});
		expect(row.importHash).toBe(rulesPageHash('Prices', 'Ale 2 cp'));
		expect(rulesPageHash('Prices', 'Ale 3 cp')).not.toBe(row.importHash);
		await expectConstraintViolation(
			createRulesPage(db, {
				universeId: here.id,
				title: 'Prices again',
				body: '',
				origin: 'import',
				sourceSystem: 'markdown',
				externalId: 'prices.md'
			}),
			'rules_page_source_key'
		);
	});

	it('refuses a page with no title', async () => {
		const here = await world();
		await expectConstraintViolation(
			createRulesPage(db, { universeId: here.id, title: '  ', body: 'x', origin: 'gm' }),
			'rules_page_title_present'
		);
	});

	it('owes the index a new page and an edited one, and nothing for a current one', async () => {
		const here = await world();
		const row = await createRulesPage(db, {
			universeId: here.id,
			title: 'Rest',
			body: 'x',
			origin: 'gm'
		});
		expect(await owed(here.id)).toEqual([row.id]);

		await point(here.id, row.id, row.updatedAt);
		expect(await owed(here.id)).toEqual([]);
		expect(
			await rulesPagesToIndex(db, 'another/model', { limit: 100, only: [here.id] })
		).toHaveLength(1);

		await updateRulesPage(db, here.id, row.id, { title: 'Rest', body: 'y' });
		// The edit lands at least a millisecond after the point's text.
		await db
			.update(rulesPage)
			.set({ updatedAt: new Date(row.updatedAt.getTime() + 1000) })
			.where(sql`${rulesPage.id} = ${row.id}`);
		expect(await owed(here.id)).toEqual([row.id]);
		expect(
			await rulesPagesToIndex(db, MODEL, { limit: 100, only: [here.id], except: [row.id] })
		).toEqual([]);
	});

	it('takes its points with it, and goes with its world', async () => {
		const here = await world();
		const gone = await createRulesPage(db, {
			universeId: here.id,
			title: unique('gone'),
			body: 'x',
			origin: 'gm'
		});
		const kept = await createRulesPage(db, {
			universeId: here.id,
			title: unique('kept'),
			body: 'x',
			origin: 'gm'
		});
		await point(here.id, gone.id, gone.updatedAt);
		await point(here.id, kept.id, kept.updatedAt);

		expect(await deleteRulesPage(db, here.id, gone.id)).toBe(true);
		expect(await pointsOf(here.id)).toBe(1);

		await deleteUniverse(db, here.id);
		expect(await pointsOf(here.id)).toBe(0);
		expect(await listRulesPages(db, here.id)).toEqual([]);
	});

	it('writes no canon: creating, editing and deleting a page leave the canon tables alone', async () => {
		const here = await world();
		// Writes of this transaction alone, on the tables canon lives in.
		await db.transaction(async (tx) => {
			const written = async () =>
				tx.execute<{ writes: string }>(sql`
					select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::text as writes
					from pg_stat_xact_user_tables
					where relname in ('entity', 'revision', 'claim', 'proposal', 'proposal_plan')`);
			const before = (await written())[0]!.writes;
			const row = await createRulesPage(tx, {
				universeId: here.id,
				title: 'Ale',
				body: 'x',
				origin: 'gm'
			});
			await updateRulesPage(tx, here.id, row.id, { title: 'Ale', body: 'y' });
			await deleteRulesPage(tx as unknown as Db, here.id, row.id);
			expect((await written())[0]!.writes).toBe(before);
		});
	});
});

describe('the screens of rules pages (LOR-2092)', () => {
	async function page(body: string, title = 'Prices') {
		const here = await world();
		const made = await createRulesPage(db, { universeId: here.id, title, body, origin: 'gm' });
		return { universeId: here.id, made };
	}

	it('neither saves nor deletes over a change made since the page was read', async () => {
		const { universeId, made } = await page('one');
		const change = (body: string, opened: Date) =>
			updateRulesPage(db, universeId, made.id, { title: made.title, body }, opened);

		const first = await change('two', made.updatedAt);
		expect(first?.updatedAt.getTime()).toBeGreaterThan(made.updatedAt.getTime());
		// The other writer read the page before that save, however soon after it was made.
		expect(await change('mine', made.updatedAt)).toBeNull();
		expect(await deleteRulesPage(db, universeId, made.id, made.updatedAt)).toBe(false);
		expect((await getRulesPage(db, universeId, made.id))?.body).toBe('two');

		expect(await deleteRulesPage(db, universeId, made.id, first!.updatedAt)).toBe(true);
	});

	it('finds the pages of its world that say every word, a title first', async () => {
		const { universeId, made } = await page('| Rope | 8 sp |', 'Harbour prices');
		const resting = await createRulesPage(db, {
			universeId,
			title: 'Resting',
			body: 'Rope bridges are no place to rest near the harbour. 100% sure_ly.',
			origin: 'gm'
		});
		const titles = async (query: string) =>
			(await findRulesPages(db, universeId, query)).map((found) => found.title);

		expect(await titles('harbour')).toEqual(['Harbour prices', 'Resting']);
		expect(await titles('rope rest')).toEqual(['Resting']);
		expect(await titles('dragon')).toEqual([]);
		expect(await titles('  ')).toEqual([]);
		// A wildcard typed is the character typed.
		expect(await titles('%')).toEqual(['Resting']);
		expect(await titles('8_sp')).toEqual([]);
		expect((await rulesPageList(db, universeId, '')).map((row) => row.id)).toEqual([
			made.id,
			resting.id
		]);
		expect((await rulesPageList(db, universeId, '8 sp')).map((row) => row.id)).toEqual([made.id]);
		const elsewhere = await world();
		expect(await rulesPageList(db, elsewhere.id, 'rope')).toEqual([]);
	});
});

describe('keeping a document of an import (LOR-2091)', () => {
	async function file() {
		const here = await world();
		const keep = async (body: string, externalIds = ['prices.md']) => {
			const { did } = await keepRulesPage(db, {
				universeId: here.id,
				sourceSystem: 'obsidian',
				externalIds,
				title: 'Prices',
				body
			});
			return did;
		};
		const bodies = async () => (await listRulesPages(db, here.id)).map((p) => p.body);
		return { universeId: here.id, keep, bodies };
	}

	it('makes it once, updates it while untouched and never over an edit', async () => {
		const { universeId, keep, bodies } = await file();

		expect(await keep('one')).toBe('kept');
		expect(await keep('one')).toBe('unchanged');
		expect(await keep('two')).toBe('updated');
		expect(await bodies()).toEqual(['two']);
		const [page] = await listRulesPages(db, universeId);
		expect(page).toMatchObject({ origin: 'import', importHash: rulesPageHash('Prices', 'two') });

		await updateRulesPage(db, universeId, page!.id, { title: 'Prices', body: 'mine' });
		expect(await keep('two')).toBe('unchanged');
		expect(await keep('three')).toBe('edited');
		expect(await bodies()).toEqual(['mine']);
	});

	it('finds the page a file made under an earlier name', async () => {
		const { keep, bodies } = await file();
		await keep('one', ['path/prices.md']);

		expect(await keep('two', ['source-id', 'path/prices.md'])).toBe('updated');
		expect(await bodies()).toEqual(['two']);
	});
});
