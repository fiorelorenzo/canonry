/**
 * A rules page into the search index (LOR-2090): chunked, embedded and written as a source
 * passage under the world's own data source, with no entry behind it. Its points are told apart by
 * their url, which a search reads only for the GM (`rulesPagesOf`).
 */
import { and, eq, type Db } from '@canonry/db';
import { rulesPage, universe } from '@canonry/db/schema';
import { detectLanguage, rulesPageUrl } from '@canonry/lang';
import {
	assertEmbeddingWidth,
	deleteLorePage,
	findPageUpdatedAt,
	upsertLoreChunks,
	type LoreChunk
} from '@canonry/vector';
import type { OwnCanon } from './entity-pipeline.js';
import type { Embedder } from './embedding.js';
import type { ChunkExtractor } from './extraction.js';
import { chunkPointId } from './point-id.js';
import { chunkRulesPage } from './rules-text.js';

export interface IndexRulesPageDeps {
	db: Db;
	extractor: ChunkExtractor;
	embedder: Embedder;
}

/** Reads the page and makes the index agree with it. Null when nothing was written: the page is
 * gone, or a newer text of it is already indexed. */
export async function indexRulesPage(
	deps: IndexRulesPageDeps,
	options: OwnCanon & { universeId: string; pageId: string }
): Promise<{ chunkCount: number } | null> {
	const { db } = deps;
	const { universeId, pageId, embeddingModel, dataSourceId } = options;
	const [page] = await db
		.select({ title: rulesPage.title, body: rulesPage.body, updatedAt: rulesPage.updatedAt })
		.from(rulesPage)
		.where(and(eq(rulesPage.universeId, universeId), eq(rulesPage.id, pageId)))
		.limit(1);
	if (!page) return null;

	const url = rulesPageUrl(pageId);
	const chunks = chunkRulesPage(page.title, page.body);
	const metadata = await Promise.all(
		chunks.map((chunk) =>
			deps.extractor({ pageTitle: page.title, breadcrumb: chunk.breadcrumb, text: chunk.text })
		)
	);
	const vectors = await deps.embedder(chunks.map((chunk) => chunk.text));
	assertEmbeddingWidth(vectors, embeddingModel, options.vectorSize);

	const indexedAt = new Date().toISOString();
	const points: LoreChunk[] = chunks.map((chunk, i) => ({
		id: chunkPointId(dataSourceId, url, chunk.index),
		vector: vectors[i]!,
		payload: {
			text: chunk.text,
			breadcrumb: chunk.breadcrumb,
			pageTitle: page.title,
			url,
			pageUpdatedAt: page.updatedAt.toISOString(),
			indexedAt,
			universeId,
			dataSourceId,
			entityId: null,
			sectionSummary: metadata[i]!.sectionSummary,
			questionsThisExcerptCanAnswer: metadata[i]!.questionsThisExcerptCanAnswer,
			excerptKeywords: metadata[i]!.excerptKeywords,
			pointKind: 'body',
			entityType: null,
			language: detectLanguage(chunk.text)
		}
	}));

	const written = await db.transaction(async (tx) => {
		// The universe first, in the order a world's deletion takes the two (`indexEntity`).
		await tx
			.select({ id: universe.id })
			.from(universe)
			.where(eq(universe.id, universeId))
			.for('key share');
		// A page deleted while it was being embedded gets no points.
		const [alive] = await tx
			.select({ id: rulesPage.id })
			.from(rulesPage)
			.where(and(eq(rulesPage.universeId, universeId), eq(rulesPage.id, pageId)))
			.for('no key update');
		if (!alive) return false;
		const stored = { universeId, model: embeddingModel, dataSourceId, url };
		const indexed = await findPageUpdatedAt(tx, stored);
		if (indexed !== null && Date.parse(indexed) > page.updatedAt.getTime()) return false;
		await deleteLorePage(tx, stored);
		await upsertLoreChunks(tx, embeddingModel, points);
		return true;
	});

	return written ? { chunkCount: points.length } : null;
}
