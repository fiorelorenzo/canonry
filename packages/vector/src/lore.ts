/**
 * Lore points: chunks of entries and of wiki pages, and each entry's name point (SPEC.md
 * §11.3, issues #57/#62), in `lore_point`. Every read names a universe and an embedding model
 * (`VectorScope`).
 *
 * A search is an exact scan of the universe's own rows, found through the btree on
 * `(universe_id, embedding_model, …)`. There is no vector index: at the sizes measured a scan
 * answers well inside table mode's budget, and it cannot return fewer rows than it has
 * (docs/retrieval-store.md).
 */
import { and, count, desc, eq, getTableColumns, sql, type SQL } from 'drizzle-orm';
import { lorePoint } from '@canonry/db/schema';
import { similarity, type Executor, type VectorScope } from './scope.js';

/**
 * Which of the two kinds of point this is (issue #703).
 *
 * `'body'` is one chunk of a wiki page or of an entity's own body. `'entity'` is one point per
 * entity carrying its name, its aliases and its type instead of any prose, so an entry a GM
 * has named and not yet written is findable at all.
 */
export type LorePointKind = 'body' | 'entity';

/** SPEC.md §11.3: text, breadcrumb, page title and url, timestamps, universe and data source,
 * and the three extracted metadata fields. `pageUpdatedAt` is the wiki's own revision
 * timestamp: indexing's idempotency check (issue #58) compares against it, not `indexedAt`,
 * which records when this pipeline last wrote the chunk. */
export interface LoreChunkPayload {
	text: string;
	breadcrumb: string;
	pageTitle: string;
	url: string;
	pageUpdatedAt: string;
	indexedAt: string;
	universeId: string;
	dataSourceId: string;
	/** The entry this point stands for, whose deletion takes the point with it. Null for a wiki
	 * page's chunk. */
	entityId: string | null;
	sectionSummary: string;
	questionsThisExcerptCanAnswer: string[];
	excerptKeywords: string[];
	/** issue #703. Every writer decides which kind it is producing. */
	pointKind: LorePointKind;
	/** The `entity.type` of the entry, or null for a wiki page's chunk. Nothing filters on it
	 * yet. */
	entityType: string | null;
	/** SPEC.md §17 (issue #125): the chunk's own content language, a BCP-47 primary subtag or
	 * `null` when it was not detected. Metadata for a future ranking signal, never a retrieval
	 * filter: a query in one language must still find a chunk in the other. */
	language: string | null;
}

export interface LoreChunk {
	id: string;
	vector: number[];
	payload: LoreChunkPayload;
}

export interface LoreHit {
	id: string;
	score: number;
	payload: LoreChunkPayload;
}

/** Rows of one insert: each carries a vector of thousands of numbers, and a wiki page or a long
 * entry can have hundreds of chunks. */
const INSERT_BATCH = 100;

/** Writes points of one model, replacing those with the same ids. */
export async function upsertLoreChunks(
	db: Executor,
	model: string,
	chunks: LoreChunk[]
): Promise<void> {
	for (let at = 0; at < chunks.length; at += INSERT_BATCH) {
		await db
			.insert(lorePoint)
			.values(
				chunks.slice(at, at + INSERT_BATCH).map(({ id, vector, payload }) => ({
					id,
					embeddingModel: model,
					universeId: payload.universeId,
					dataSourceId: payload.dataSourceId,
					entityId: payload.entityId,
					url: payload.url,
					pointKind: payload.pointKind,
					entityType: payload.entityType,
					language: payload.language,
					text: payload.text,
					breadcrumb: payload.breadcrumb,
					pageTitle: payload.pageTitle,
					pageUpdatedAt: new Date(payload.pageUpdatedAt),
					indexedAt: new Date(payload.indexedAt),
					sectionSummary: payload.sectionSummary,
					questions: payload.questionsThisExcerptCanAnswer,
					excerptKeywords: payload.excerptKeywords,
					embedding: vector
				}))
			)
			// A point's id is derived from its source, its url and its position, so what a second
			// write of it may change is what it says.
			.onConflictDoUpdate({
				target: [lorePoint.id, lorePoint.embeddingModel],
				set: Object.fromEntries(
					(
						[
							'entityType',
							'language',
							'text',
							'breadcrumb',
							'pageTitle',
							'pageUpdatedAt',
							'indexedAt',
							'sectionSummary',
							'questions',
							'excerptKeywords',
							'embedding'
						] as const
					).map((column) => [column, sql.raw(`excluded."${lorePoint[column].name}"`)])
				)
			});
	}
}

/** Case-insensitive glob match: `*` matches any run of characters, everything else is literal.
 * Enough for issue #62's exclusion patterns ("stop using this wiki" as
 * `https://wiki.example.com/*`, or a single page's exact url). */
export function urlMatchesPattern(url: string, pattern: string): boolean {
	const escaped = pattern
		.split('*')
		.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
		.join('.*');
	return new RegExp(`^${escaped}$`, 'i').test(url);
}

export interface LoreQuery extends VectorScope {
	vector: number[];
	/** issue #62: url patterns to drop from the result, applied to the ranked rows. */
	excludedUrlPatterns?: string[];
	limit?: number;
	scoreThreshold?: number;
}

export async function queryLore(db: Executor, query: LoreQuery): Promise<LoreHit[]> {
	const { embedding: _embedding, ...columns } = getTableColumns(lorePoint);
	const rows = await db
		.select({ ...columns, score: similarity(lorePoint.embedding, query.vector).as('score') })
		.from(lorePoint)
		.where(scopeOf(query))
		.orderBy(desc(sql`score`), lorePoint.id)
		.limit(query.limit ?? 10);
	const threshold = query.scoreThreshold ?? -Infinity;
	const patterns = query.excludedUrlPatterns ?? [];
	return rows
		.filter(
			(row) =>
				row.score >= threshold && !patterns.some((pattern) => urlMatchesPattern(row.url, pattern))
		)
		.map((row) => ({
			id: row.id,
			score: row.score,
			payload: {
				text: row.text,
				breadcrumb: row.breadcrumb,
				pageTitle: row.pageTitle,
				url: row.url,
				pageUpdatedAt: row.pageUpdatedAt.toISOString(),
				indexedAt: row.indexedAt.toISOString(),
				universeId: row.universeId,
				dataSourceId: row.dataSourceId,
				entityId: row.entityId,
				sectionSummary: row.sectionSummary,
				questionsThisExcerptCanAnswer: row.questions,
				excerptKeywords: row.excerptKeywords,
				pointKind: row.pointKind,
				entityType: row.entityType,
				language: row.language
			}
		}));
}

const scopeOf = (scope: VectorScope): SQL =>
	and(eq(lorePoint.universeId, scope.universeId), eq(lorePoint.embeddingModel, scope.model))!;

/** One data source's points, one page's (or one entry's) when `url` is named, optionally of one
 * kind. */
export interface LorePage extends VectorScope {
	dataSourceId: string;
	url?: string;
	pointKind?: LorePointKind;
}

const pageOf = (page: LorePage): SQL =>
	and(
		scopeOf(page),
		eq(lorePoint.dataSourceId, page.dataSourceId),
		page.url === undefined ? undefined : eq(lorePoint.url, page.url),
		page.pointKind === undefined ? undefined : eq(lorePoint.pointKind, page.pointKind)
	)!;

/**
 * Deletes one page's points. `pointKind` omitted means both kinds, which is what a wiki page,
 * which only ever has body chunks, wants. `pointKind: 'body'` is what keeps an entry's name
 * point when its body is emptied (issue #703).
 */
export async function deleteLorePage(
	db: Executor,
	page: LorePage & { url: string }
): Promise<void> {
	await db.delete(lorePoint).where(pageOf(page));
}

export async function countLorePoints(db: Executor, page: LorePage): Promise<number> {
	const [row] = await db.select({ total: count() }).from(lorePoint).where(pageOf(page));
	return row!.total;
}

/** The stored `pageUpdatedAt` of a page's body chunks, or of the kind `page` names, or `null`
 * if there is none: a crawl skips a page that has not changed (issue #58), and an entry's run
 * gives way to a newer one (LOR-1794). */
export async function findPageUpdatedAt(
	db: Executor,
	page: LorePage & { url: string }
): Promise<string | null> {
	const [row] = await db
		.select({ updatedAt: lorePoint.pageUpdatedAt })
		.from(lorePoint)
		.where(pageOf({ pointKind: 'body', ...page }))
		.limit(1);
	return row?.updatedAt.toISOString() ?? null;
}

/** Whether this world has anything to search under this model. */
export async function hasLorePoints(db: Executor, scope: VectorScope): Promise<boolean> {
	const rows = await db.select({ id: lorePoint.id }).from(lorePoint).where(scopeOf(scope)).limit(1);
	return rows.length > 0;
}
