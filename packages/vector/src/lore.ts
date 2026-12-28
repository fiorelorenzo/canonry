/**
 * Lore points: chunks of entries and of wiki pages, and each entry's name point (SPEC.md
 * §11.3, issues #57/#62), in `lore_point`. Every read names a universe and an embedding model
 * (`VectorScope`).
 *
 * A search has two legs over the same rows: by meaning (`queryLore`) and by words
 * (`queryKeywords`), which `@canonry/indexing` fuses. The first is an exact scan of the
 * universe's own rows, found through the btree on
 * `(universe_id, embedding_model, …)`. There is no vector index: at the sizes measured a scan
 * answers well inside table mode's budget, and it cannot return fewer rows than it has
 * (docs/retrieval-store.md).
 */
import {
	and,
	count,
	desc,
	eq,
	getTableColumns,
	like,
	notLike,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { RULES_PAGE_URL_PREFIX } from '@canonry/db';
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

/**
 * What a search reads. **A rules page's points are read only when `rulesPagesOf` names the
 * universe whose pages they are** (LOR-2090): they are GM only, so a reader that says nothing gets
 * none of them. A `derived` universe reads its base universe's points and, through this, its own
 * pages, never the base's.
 */
export interface SearchScope extends VectorScope {
	rulesPagesOf?: string | undefined;
}

export interface LoreQuery extends SearchScope {
	vector: number[];
	/** issue #62: url patterns to drop from the result, applied to the ranked rows. */
	excludedUrlPatterns?: string[];
	limit?: number;
	scoreThreshold?: number;
}

/** Every column a hit is made of: the vector and the words are searched, never read back. */
const { embedding: _embedding, fts: _fts, ...hitColumns } = getTableColumns(lorePoint);
type HitRow = Pick<typeof lorePoint.$inferSelect, keyof typeof hitColumns> & { score: number };

/** issue #62: the rows whose url no exclusion pattern matches, as hits. */
function hitsOf(rows: HitRow[], excludedUrlPatterns: string[]): LoreHit[] {
	return rows
		.filter((row) => !excludedUrlPatterns.some((pattern) => urlMatchesPattern(row.url, pattern)))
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

export async function queryLore(db: Executor, query: LoreQuery): Promise<LoreHit[]> {
	const rows = await db
		.select({ ...hitColumns, score: similarity(lorePoint.embedding, query.vector).as('score') })
		.from(lorePoint)
		.where(searchOf(query))
		.orderBy(desc(sql`score`), lorePoint.id)
		.limit(query.limit ?? 10);
	const threshold = query.scoreThreshold ?? -Infinity;
	return hitsOf(
		rows.filter((row) => row.score >= threshold),
		query.excludedUrlPatterns ?? []
	);
}

/**
 * The question's words as English, Italian and neither read them, any of which may match: a
 * question is in one language and the passage that answers it may be in the other. A word that
 * is a stopword in English or in Italian is left out of all three, or the configuration that
 * does not know it would match "the" or "di" and rank every passage that holds only that
 * (LOR-1260). `to_tsvector` rather than `plainto_tsquery`, which raises a notice per stopword.
 * No words at all is NULL, which matches nothing.
 */
const anyWordOf = (text: string): SQL => sql`(
	select string_agg(distinct quote_literal(lexeme), ' | ')::tsquery
	from regexp_split_to_table(lower(${text}), '[^[:alnum:]]+') word,
		unnest(tsvector_to_array(to_tsvector('english', word))
			|| tsvector_to_array(to_tsvector('italian', word))
			|| tsvector_to_array(to_tsvector('simple', word))) lexeme
	where to_tsvector('english', word) <> ''::tsvector
		and to_tsvector('italian', word) <> ''::tsvector
)`;

export interface LegsQuery extends Omit<LoreQuery, 'scoreThreshold'> {
	/** The question as asked, whose words the keyword leg looks for. */
	text: string;
}

export interface LoreLegHits {
	/** The nearest points by meaning, best first. */
	dense: LoreHit[];
	/** The points holding words of the question, best first by Postgres's full-text rank, each
	 * scored by its similarity, as the dense ones are. */
	keyword: LoreHit[];
}

/**
 * Both legs of a search in one statement, so that a search holds one connection of the pool
 * whichever legs it has. `limit` is each leg's.
 */
export async function queryLoreLegs(db: Executor, query: LegsQuery): Promise<LoreLegHits> {
	const limit = query.limit ?? 10;
	const words = anyWordOf(query.text);
	// Ranked first and scored after: the similarity is computed for the rows kept alone.
	const matched = db
		.select({
			...hitColumns,
			embedding: lorePoint.embedding,
			rank: sql<number>`ts_rank_cd(${lorePoint.fts}, ${words}, 1)`.as('rank')
		})
		.from(lorePoint)
		.where(and(searchOf(query), sql`${lorePoint.fts} @@ ${words}`))
		.orderBy(desc(sql`rank`), lorePoint.id)
		.limit(limit)
		.as('matched');
	const columns = Object.fromEntries(
		(Object.keys(hitColumns) as (keyof typeof hitColumns)[]).map((name) => [name, matched[name]])
	) as Pick<typeof matched, keyof typeof hitColumns>;
	const dense = db
		.select({
			...hitColumns,
			score: similarity(lorePoint.embedding, query.vector).as('score'),
			rank: sql<number | null>`null::real`.as('rank')
		})
		.from(lorePoint)
		.where(searchOf(query))
		.orderBy(desc(sql`score`), lorePoint.id)
		.limit(limit);
	const keyword = db
		.select({
			...columns,
			score: similarity(matched.embedding, query.vector).as('score'),
			rank: matched.rank
		})
		.from(matched);
	const rows = await unionAll(dense, keyword);
	const found = (worded: boolean): LoreHit[] =>
		hitsOf(
			rows
				.filter((row) => (row.rank !== null) === worded)
				// A union keeps no order of its own.
				.sort((a, b) =>
					worded
						? b.rank! - a.rank! || compare(a.id, b.id)
						: b.score - a.score || compare(a.id, b.id)
				),
			query.excludedUrlPatterns ?? []
		);
	return { dense: found(false), keyword: found(true) };
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const scopeOf = (scope: VectorScope): SQL =>
	and(eq(lorePoint.universeId, scope.universeId), eq(lorePoint.embeddingModel, scope.model))!;

const RULES_URL = `${RULES_PAGE_URL_PREFIX}%`;

/** `scopeOf` for a search, which adds or leaves out rules pages (`SearchScope`). */
const searchOf = ({ universeId, model, rulesPagesOf }: SearchScope): SQL => {
	if (rulesPagesOf === universeId) return scopeOf({ universeId, model });
	const others = and(scopeOf({ universeId, model }), notLike(lorePoint.url, RULES_URL))!;
	if (rulesPagesOf === undefined) return others;
	return or(
		others,
		and(scopeOf({ universeId: rulesPagesOf, model }), like(lorePoint.url, RULES_URL))
	)!;
};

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

/** Whether there is anything to search in this scope under this model. */
export async function hasLorePoints(db: Executor, scope: SearchScope): Promise<boolean> {
	const rows = await db
		.select({ id: lorePoint.id })
		.from(lorePoint)
		.where(searchOf(scope))
		.limit(1);
	return rows.length > 0;
}
