/**
 * The chunk -> extract -> embed -> upsert pipeline over the pages of a data source
 * (SPEC.md §7/§11.3, issue #58). Every dependency is injected - the page source, the
 * extractor, the embedder, the database. Nothing here crawls a live wiki: the one page
 * source is the bench's markdown vault (`packages/bench/src/corpus/vault.ts`).
 */
import type { Db } from '@canonry/db';
import {
	markIndexed,
	markIndexingFailed,
	markIndexingStarted,
	requireIndexableDataSource
} from '@canonry/db';
import {
	assertEmbeddingWidth,
	countLorePoints,
	deleteLorePage,
	findPageUpdatedAt,
	upsertLoreChunks,
	type LoreChunk
} from '@canonry/vector';
import { detectLanguage } from '@canonry/lang';
import { chunkWikiPage, DEFAULT_CHUNK_TOKEN_BUDGET } from './chunking.js';
import type { ChunkExtractor } from './extraction.js';
import type { Embedder } from './embedding.js';
import { chunkPointId } from './point-id.js';

export interface WikiPage {
	title: string;
	url: string;
	wikitext: string;
	updatedAt: Date;
}

export interface WikiClient {
	listPageTitles(): Promise<string[]>;
	getPage(title: string): Promise<WikiPage>;
}

export interface IndexDataSourcePageDeps {
	wikiClient: WikiClient;
	extractor: ChunkExtractor;
	embedder: Embedder;
}

export interface IndexDataSourceDeps extends IndexDataSourcePageDeps {
	db: Db;
}

export interface IndexDataSourceOptions {
	dataSourceId: string;
	/** Which universe's points this run writes. Explicit rather than read off
	 * `data_source.universe_id` because that column is nullable for a shared official
	 * corpus (source.ts's own comment): the caller decides. */
	universeId: string;
	/** `embeddingModelKey` of the model `deps.embedder` calls, and its width. */
	embeddingModel: string;
	vectorSize: number;
	chunkTokenBudget?: number;
}

export interface IndexPageOutcome {
	title: string;
	url: string;
	skipped: boolean;
	chunkCount: number;
}

export interface IndexDataSourceResult {
	pages: IndexPageOutcome[];
	pagesIndexed: number;
	pagesSkipped: number;
	/** The data source's total point count after this run, across every page it has ever
	 * indexed - not just the pages this run touched (issue #58's incremental crawl means
	 * most runs touch only a handful). */
	totalChunkCount: number;
}

/** Indexes one page if (and only if) it changed since the last run - the idempotency
 * check of issue #58: an unchanged page's `updatedAt` compares equal to what is already
 * stored, and the pipeline makes zero extractor, embedder and write calls for it. */
async function indexPage(
	deps: IndexDataSourceDeps,
	options: IndexDataSourceOptions,
	title: string
): Promise<IndexPageOutcome> {
	const page = await deps.wikiClient.getPage(title);
	const pageUpdatedAt = page.updatedAt.toISOString();

	const stored = {
		universeId: options.universeId,
		model: options.embeddingModel,
		dataSourceId: options.dataSourceId,
		url: page.url
	};
	const existingUpdatedAt = await findPageUpdatedAt(deps.db, stored);
	if (existingUpdatedAt === pageUpdatedAt) {
		return { title: page.title, url: page.url, skipped: true, chunkCount: 0 };
	}

	const wikiChunks = chunkWikiPage(page.title, page.wikitext, {
		tokenBudget: options.chunkTokenBudget ?? DEFAULT_CHUNK_TOKEN_BUDGET
	});

	const metadata = await Promise.all(
		wikiChunks.map((chunk) =>
			deps.extractor({ pageTitle: page.title, breadcrumb: chunk.breadcrumb, text: chunk.text })
		)
	);
	const vectors = await deps.embedder(wikiChunks.map((chunk) => chunk.text));
	assertEmbeddingWidth(vectors, options.embeddingModel, options.vectorSize);

	const indexedAt = new Date().toISOString();
	const loreChunks: LoreChunk[] = wikiChunks.map((chunk, i) => {
		const chunkMetadata = metadata[i]!;
		return {
			id: chunkPointId(options.dataSourceId, page.url, chunk.index),
			vector: vectors[i]!,
			payload: {
				text: chunk.text,
				breadcrumb: chunk.breadcrumb,
				pageTitle: page.title,
				url: page.url,
				pageUpdatedAt,
				indexedAt,
				universeId: options.universeId,
				dataSourceId: options.dataSourceId,
				entityId: null,
				sectionSummary: chunkMetadata.sectionSummary,
				questionsThisExcerptCanAnswer: chunkMetadata.questionsThisExcerptCanAnswer,
				excerptKeywords: chunkMetadata.excerptKeywords,
				// issue #703. A wiki crawl only ever writes body chunks, and a wiki page belongs
				// to no entity, so there is no type to carry here.
				pointKind: 'body',
				entityType: null,
				// SPEC.md §17, issue #125: the chunk's own language, detected from its own
				// text (not the page's, not the universe's - a page can be mixed), so a future
				// ranking change has it to read. `detectLanguage` is the same conservative
				// heuristic an entry's `language` column uses: null for short text, a roster of
				// names, or a genuinely mixed passage. Never fed into `queryLore`'s filter -
				// see `LoreChunkPayload.language`'s own doc comment for why.
				language: detectLanguage(chunk.text)
			}
		};
	});

	// Stale chunks first, in case this page shrank since the last run and would otherwise leave
	// points at indices past the new chunk count. One transaction, so a search never sees the
	// page half written.
	await deps.db.transaction(async (tx) => {
		await deleteLorePage(tx, stored);
		await upsertLoreChunks(tx, options.embeddingModel, loreChunks);
	});

	return { title: page.title, url: page.url, skipped: false, chunkCount: loreChunks.length };
}

/**
 * Indexes every page of a data source's wiki, incrementally and idempotently. Refuses to
 * run at all unless `requireIndexableDataSource` (issue #61's enforcement point) clears
 * the source first - a data source whose licence has not been reviewed never reaches the
 * crawl, let alone the pipeline's other steps.
 */
export async function indexDataSource(
	deps: IndexDataSourceDeps,
	options: IndexDataSourceOptions
): Promise<IndexDataSourceResult> {
	await requireIndexableDataSource(deps.db, options.dataSourceId);
	await markIndexingStarted(deps.db, options.dataSourceId);

	try {
		const titles = await deps.wikiClient.listPageTitles();
		const pages: IndexPageOutcome[] = [];
		for (const title of titles) {
			pages.push(await indexPage(deps, options, title));
		}

		const totalChunkCount = await countLorePoints(deps.db, {
			universeId: options.universeId,
			model: options.embeddingModel,
			dataSourceId: options.dataSourceId
		});

		await markIndexed(deps.db, options.dataSourceId, { chunkCount: totalChunkCount });

		return {
			pages,
			pagesIndexed: pages.filter((p) => !p.skipped).length,
			pagesSkipped: pages.filter((p) => p.skipped).length,
			totalChunkCount
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await markIndexingFailed(deps.db, options.dataSourceId, message);
		throw error;
	}
}
