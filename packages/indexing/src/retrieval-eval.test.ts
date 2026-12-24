/**
 * Wires this package's real retrieval path (storage in Postgres, `scoreLoreHits`'s keyword
 * boost, issue #62's exclusion filter) into `packages/eval`'s retrieval harness (SPEC.md
 * §11.4), so top-k/threshold/keyword-boost are a measurement against a real gold corpus
 * rather than an argument. Uses `hashingEmbedder` (no network dependency, see
 * embedding.ts) since this box has no AI Gateway credentials to call a real embedding
 * model with - the harness numbers below are what that local vectoriser scores, not a
 * claim about the production embedding model's MRR.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	runRetrievalEval,
	valdoriaReachRetrieval,
	type GoldQuestion,
	type RetrievalCorpus,
	type RetrievalHit,
	type Retriever
} from '@canonry/eval';
import { queryLore, upsertLoreChunks, type LoreChunk } from '@canonry/vector';
import { hashingEmbedder } from './embedding.js';
import { closeDb, type Db } from '@canonry/db';
import { HASH_MODEL, insertCorpusScope, openTestDb } from './test-db.js';
import { detectLanguage } from '@canonry/lang';

let db: Db;
let scope: { universeId: string; dataSourceId: string };

async function seedCorpus(corpus: RetrievalCorpus): Promise<void> {
	const vectors = await hashingEmbedder(corpus.chunks.map((chunk) => chunk.text));
	const loreChunks: LoreChunk[] = corpus.chunks.map((chunk, i) => ({
		id: randomUUID(),
		vector: vectors[i]!,
		payload: {
			text: chunk.text,
			breadcrumb: chunk.breadcrumb,
			pageTitle: chunk.entitySlug,
			// The gold corpus has no real url; its chunk id is round-tripped through this
			// field so the retriever can map a hit back to the corpus's own id.
			url: chunk.id,
			pageUpdatedAt: '2026-01-01T00:00:00.000Z',
			indexedAt: '2026-01-01T00:00:00.000Z',
			universeId: scope.universeId,
			dataSourceId: scope.dataSourceId,
			entityId: null,
			sectionSummary: chunk.text.slice(0, 120),
			questionsThisExcerptCanAnswer: [],
			excerptKeywords: chunk.keywords ?? [],
			pointKind: 'body',
			entityType: null,
			language: detectLanguage(chunk.text)
		}
	}));
	await upsertLoreChunks(db, HASH_MODEL, loreChunks);
}

const postgresRetriever: Retriever = async (question: GoldQuestion): Promise<RetrievalHit[]> => {
	const [vector] = await hashingEmbedder([question.question]);
	const hits = await queryLore(db, {
		vector: vector!,
		universeId: scope.universeId,
		model: HASH_MODEL,
		limit: 200
	});
	return hits.map((hit) => ({ chunkId: hit.payload.url, score: hit.score }));
};

describe("packages/indexing retriever wired into packages/eval's retrieval harness (SPEC.md §11.4)", () => {
	beforeAll(async () => {
		db = openTestDb();
		scope = await insertCorpusScope(db);
		await seedCorpus(valdoriaReachRetrieval);
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('scores above a never-hit baseline on the Valdoria Reach gold corpus, at the SPEC.md §11.4 defaults', async () => {
		const report = await runRetrievalEval(valdoriaReachRetrieval, postgresRetriever, {
			topK: 8,
			threshold: 0.5,
			thresholdSweep: [0, 0.1, 0.25, 0.5, 0.75]
		});

		console.log(
			'[retrieval-eval] top-k=%d threshold=%s MRR=%s recallAtK=%o thresholdEffect=%o',
			report.topK,
			report.threshold,
			report.mrr.toFixed(3),
			report.recallAtK,
			report.thresholdEffect.map((e) => ({
				threshold: e.threshold,
				meanRecallAtTopK: Number(e.meanRecallAtTopK.toFixed(3)),
				meanResultCount: Number(e.meanResultCount.toFixed(2))
			}))
		);

		expect(report.mrr).toBeGreaterThan(0);
		expect(report.recallAtK[report.topK]).toBeGreaterThan(0);
	});
});
