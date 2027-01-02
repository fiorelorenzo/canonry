/**
 * The rules pages of a world (LOR-2090): create, read, edit, delete, list, and what the search
 * index owes them. Every query names the universe. Who may call them is the caller's check: a
 * rules page is GM only, and no function here knows who is asking.
 */
import { createHash } from 'node:crypto';
import { rulesPageUrl } from '@canonry/lang';
import { and, asc, eq, ilike, inArray, ne, notInArray, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { rulesPage, type RulesPageOrigin } from '../schema/rules-page.js';
import { dataSource } from '../schema/source.js';
import { universe } from '../schema/universe.js';
import { lorePoint } from '../schema/vector.js';
import { OWN_CANON_DATA_SOURCE_NAME } from './sources.js';

export type RulesPageRow = typeof rulesPage.$inferSelect;

/** What an import's write of a page hashes to: its title and its text as stored. */
export function rulesPageHash(title: string, body: string): string {
	return createHash('sha256')
		.update(JSON.stringify([title, body]))
		.digest('hex');
}

const inUniverse = (universeId: string, id: string) =>
	and(eq(rulesPage.universeId, universeId), eq(rulesPage.id, id));

export interface CreateRulesPageInput {
	universeId: string;
	title: string;
	body: string;
	origin: RulesPageOrigin;
	sourceSystem?: string;
	externalId?: string;
}

export async function createRulesPage(
	db: Pick<Db, 'insert'>,
	input: CreateRulesPageInput
): Promise<RulesPageRow> {
	const now = new Date();
	const [row] = await db
		.insert(rulesPage)
		.values({
			universeId: input.universeId,
			title: input.title,
			body: input.body,
			origin: input.origin,
			sourceSystem: input.sourceSystem ?? null,
			externalId: input.externalId ?? null,
			importHash: input.origin === 'import' ? rulesPageHash(input.title, input.body) : null,
			createdAt: now,
			updatedAt: now
		})
		.returning();
	if (!row) throw new Error('createRulesPage: insert returned no row');
	return row;
}

export async function getRulesPage(
	db: Pick<Db, 'select'>,
	universeId: string,
	id: string
): Promise<RulesPageRow | null> {
	const [row] = await db.select().from(rulesPage).where(inUniverse(universeId, id)).limit(1);
	return row ?? null;
}

/** A write's `updatedAt`: later than the one before even within one millisecond, since it is
 * what tells a writer that the page changed. */
const written = () =>
	sql`greatest(${new Date().toISOString()}::timestamptz, ${rulesPage.updatedAt} + interval '1 millisecond')`;

const unchangedSince = (opened: Date | undefined) =>
	opened ? eq(rulesPage.updatedAt, opened) : undefined;

/** The GM's edit. Null when the world has no such page, or when `opened` (the page's
 * `updatedAt` as the writer read it) is given and the page was changed since. */
export async function updateRulesPage(
	db: Pick<Db, 'update'>,
	universeId: string,
	id: string,
	change: { title: string; body: string },
	opened?: Date
): Promise<RulesPageRow | null> {
	const [row] = await db
		.update(rulesPage)
		.set({
			title: change.title,
			body: change.body,
			updatedAt: written()
		})
		.where(and(inUniverse(universeId, id), unchangedSince(opened)))
		.returning();
	return row ?? null;
}

/** The page and what the search index holds of it. False when the world has no such page, or
 * when `opened` is given and the page was changed since. */
export async function deleteRulesPage(
	db: Db,
	universeId: string,
	id: string,
	opened?: Date
): Promise<boolean> {
	return db.transaction(async (tx) => {
		// The page first: its row lock waits for an indexing run that holds it, whose points the
		// next statement then sees.
		const gone = await tx
			.delete(rulesPage)
			.where(and(inUniverse(universeId, id), unchangedSince(opened)))
			.returning({ id: rulesPage.id });
		if (gone.length === 0) return false;
		await tx
			.delete(lorePoint)
			.where(and(eq(lorePoint.universeId, universeId), eq(lorePoint.url, rulesPageUrl(id))));
		return true;
	});
}

export async function listRulesPages(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<RulesPageRow[]> {
	return db
		.select()
		.from(rulesPage)
		.where(eq(rulesPage.universeId, universeId))
		.orderBy(asc(rulesPage.title), asc(rulesPage.id));
}

export const wordsOf = (query: string): string[] => query.split(/\s+/).filter(Boolean);
const contains = (word: string): string => `%${word.replace(/[\\%_]/g, '\\$&')}%`;
/** Every word of `query` is in the title or in the text. Every page, when there is none. */
const saying = (query: string) =>
	wordsOf(query).map((word) =>
		or(ilike(rulesPage.title, contains(word)), ilike(rulesPage.body, contains(word)))
	);

/** What a row of the list is drawn from: the text only as far as its one line needs. */
export interface RulesPageListRow {
	id: string;
	title: string;
	origin: RulesPageOrigin;
	externalId: string | null;
	opening: string;
}

/** The pages of a world that say every word of `query`, by title. */
export async function rulesPageList(
	db: Pick<Db, 'select'>,
	universeId: string,
	query = ''
): Promise<RulesPageListRow[]> {
	return db
		.select({
			id: rulesPage.id,
			title: rulesPage.title,
			origin: rulesPage.origin,
			externalId: rulesPage.externalId,
			opening: sql<string>`left(${rulesPage.body}, 600)`
		})
		.from(rulesPage)
		.where(and(eq(rulesPage.universeId, universeId), ...saying(query)))
		.orderBy(asc(rulesPage.title), asc(rulesPage.id));
}

/** The GM's quick search (palette, table): the pages that say every word typed, those whose
 * title does first. Nothing for no words. */
export async function findRulesPages(
	db: Pick<Db, 'select'>,
	universeId: string,
	query: string,
	limit = 5
): Promise<{ id: string; title: string }[]> {
	const words = wordsOf(query);
	if (words.length === 0) return [];
	const titled = and(...words.map((word) => ilike(rulesPage.title, contains(word))))!;
	return db
		.select({ id: rulesPage.id, title: rulesPage.title })
		.from(rulesPage)
		.where(and(eq(rulesPage.universeId, universeId), ...saying(query)))
		.orderBy(sql`case when ${titled} then 0 else 1 end`, asc(rulesPage.title), asc(rulesPage.id))
		.limit(limit);
}

/** Which of `ids` the world still has a page by. */
export async function heldRulesPageIds(
	db: Pick<Db, 'select'>,
	universeId: string,
	ids: string[]
): Promise<Set<string>> {
	if (ids.length === 0) return new Set();
	const rows = await db
		.select({ id: rulesPage.id })
		.from(rulesPage)
		.where(and(eq(rulesPage.universeId, universeId), inArray(rulesPage.id, ids)));
	return new Set(rows.map((row) => row.id));
}

export async function hasRulesPages(db: Pick<Db, 'select'>, universeId: string): Promise<boolean> {
	const rows = await db
		.select({ id: rulesPage.id })
		.from(rulesPage)
		.where(eq(rulesPage.universeId, universeId))
		.limit(1);
	return rows.length > 0;
}

export async function countRulesPages(db: Pick<Db, 'select'>, universeId: string): Promise<number> {
	const [row] = await db
		.select({ n: sql<number>`count(*)::int` })
		.from(rulesPage)
		.where(eq(rulesPage.universeId, universeId));
	return row!.n;
}

/** The pages of a world that an import of this format made, by where it read each. */
export async function rulesPagesBySource(
	db: Pick<Db, 'select'>,
	universeId: string,
	sourceSystem: string
): Promise<Map<string, RulesPageRow>> {
	const rows = await db
		.select()
		.from(rulesPage)
		.where(and(eq(rulesPage.universeId, universeId), eq(rulesPage.sourceSystem, sourceSystem)));
	return new Map(rows.map((row) => [row.externalId!, row]));
}

/** What an import's keeping of a document did to the world's page of it: made it, updated it,
 * found it saying the same, or left it as the GM edited it. */
export type KeptRulesPage = 'kept' | 'updated' | 'unchanged' | 'edited';

/** The state of a page an import made, against what the source says now. */
export function rulesPageState(
	page: Pick<RulesPageRow, 'title' | 'body' | 'importHash'>,
	source: { title: string; body: string }
): Exclude<KeptRulesPage, 'kept'> {
	const now = rulesPageHash(source.title, source.body);
	if (page.importHash === now || rulesPageHash(page.title, page.body) === now) return 'unchanged';
	return rulesPageHash(page.title, page.body) === page.importHash ? 'updated' : 'edited';
}

/**
 * Keeps a document of an import as a rules page: a new one, or the one an earlier import of the
 * same file made, which is updated only while the GM has not edited it. `externalIds` are what a
 * file is known by, the source's own id first. `id` is the page's.
 */
export async function keepRulesPage(
	db: Db,
	input: {
		universeId: string;
		sourceSystem: string;
		externalIds: string[];
		title: string;
		body: string;
	}
): Promise<{ did: KeptRulesPage; id: string }> {
	const { universeId, sourceSystem, externalIds, title, body } = input;
	return db.transaction(async (tx) => {
		const made = await tx
			.insert(rulesPage)
			.values({
				universeId,
				title,
				body,
				origin: 'import',
				sourceSystem,
				externalId: externalIds[0]!,
				importHash: rulesPageHash(title, body),
				createdAt: new Date(),
				updatedAt: new Date()
			})
			// The file's page is there already, made under its first name or an earlier one.
			.onConflictDoNothing()
			.returning({ id: rulesPage.id });
		const earlier = await tx
			.select()
			.from(rulesPage)
			.where(
				and(
					eq(rulesPage.universeId, universeId),
					eq(rulesPage.sourceSystem, sourceSystem),
					inArray(rulesPage.externalId, externalIds),
					made[0] ? ne(rulesPage.id, made[0].id) : undefined
				)
			)
			.for('update');
		const page = earlier[0];
		if (!page) return { did: 'kept', id: made[0]!.id };
		// Made a moment ago beside the page an earlier name of the file made: that one stands.
		if (made[0]) await tx.delete(rulesPage).where(eq(rulesPage.id, made[0].id));
		const state = rulesPageState(page, { title, body });
		if (state === 'edited') return { did: state, id: page.id };
		await tx
			.update(rulesPage)
			.set({
				importHash: rulesPageHash(title, body),
				...(state === 'updated' ? { title, body, updatedAt: written() } : {})
			})
			.where(eq(rulesPage.id, page.id));
		return { did: state, id: page.id };
	});
}

/** A page whose text the index does not hold under a model, and who pays nothing to index it. */
export interface RulesPageToIndex {
	id: string;
	universeId: string;
	ownerUserId: string;
}

/**
 * The pages with no point of their current text under `model`: new, edited since, written while no
 * model was configured, or indexed under another one. Oldest change first.
 */
export async function rulesPagesToIndex(
	db: Pick<Db, 'select'>,
	model: string,
	options: { limit: number; except?: string[]; only?: string[] | undefined }
): Promise<RulesPageToIndex[]> {
	return db
		.select({
			id: rulesPage.id,
			universeId: rulesPage.universeId,
			ownerUserId: universe.ownerUserId
		})
		.from(rulesPage)
		.innerJoin(universe, eq(universe.id, rulesPage.universeId))
		.leftJoin(
			dataSource,
			and(
				eq(dataSource.universeId, rulesPage.universeId),
				eq(dataSource.name, OWN_CANON_DATA_SOURCE_NAME)
			)
		)
		.where(
			and(
				options.except?.length ? notInArray(rulesPage.id, options.except) : undefined,
				options.only ? inArray(rulesPage.universeId, options.only) : undefined,
				sql`not exists (
					select 1 from ${lorePoint} p
					where p.universe_id = ${rulesPage.universeId}
						and p.embedding_model = ${model}
						and p.data_source_id = ${dataSource.id}
						and p.url = ${rulesPageUrl('')}::text || ${rulesPage.id}::text
						and p.page_updated_at >= ${rulesPage.updatedAt}
				)`
			)
		)
		.orderBy(asc(rulesPage.updatedAt))
		.limit(options.limit);
}
