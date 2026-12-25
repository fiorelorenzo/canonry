/**
 * Indexes the seeded corpus through the product's own per-entity pipeline
 * (`indexEntity`, `@canonry/indexing`, issue #164) instead of a hand-rolled copy of it.
 *
 * The previous version of this file (`indexOwnCanon`, issue #168's own finding) chunked,
 * extracted and embedded by hand, because when it was written nothing indexed a
 * universe's own canon at all. Issue #164 shipped that path in `entity-pipeline.ts` -
 * `indexEntity` for one entity, `resolveOwnCanon` for the model key and data
 * source it writes to - and the canon-save-job worker (`apps/web/src/lib/server/jobs/
 * canon-save.ts`) now calls it on every save. Keeping a second implementation here would
 * have meant the bench measuring a pipeline nothing ships, drifting from the real one on
 * the next change to chunking, extraction or the payload shape.
 *
 * The only thing this file does that `indexEntity` does not is the loop over the whole
 * corpus: a real save indexes one entity, seeding the bench indexes all of them at once.
 */
import { eq, type Db } from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import { resolveModel } from '@canonry/ai';
import { aliasTexts } from '@canonry/lang';
import { heuristicExtractor, indexEntity, resolveOwnCanon } from '@canonry/indexing';
import { matchTextFor, oneLineSummary } from '@canonry/import';
import { benchEmbedder } from './embedder.js';

export interface IndexedCanon {
	/** The model key the points were written under. */
	embeddingModel: string;
	chunks: number;
	/** Issue #703: one entity-level point per entity, beside the body chunks, so a corpus of
	 * N entities has N of these however few of them have prose. Counted separately because
	 * `chunks` is what every retrieval number in `docs/eval.md` is stated against. */
	entityPoints: number;
	vectorSize: number;
}

/**
 * Indexes every entity currently seeded in `universeId`, one `indexEntity` call each -
 * the same call the canon-save-job worker makes, run once per entity instead of once per
 * save. `heuristicExtractor` for chunk metadata, matching production: the embedding call
 * is the only one that touches the gateway.
 *
 * `options.chunkTokenBudget` and `options.embeddingModel` exist for one reason: issue
 * #168's own caveat that this corpus chunks one entity into one chunk, so a retrieval
 * question competes against every other entity in the world on a single whole-body
 * vector. Overriding the budget re-chunks finer without touching the shipped
 * `DEFAULT_CHUNK_TOKEN_BUDGET`; filing the points under another model key keeps that
 * experiment out of the real ones, so a one-off finer-chunking measurement can never leave
 * stale points for the real run to trip over later (the way the previous hand-rolled indexer's slug-keyed points did).
 */
export async function indexCorpus(
	db: Db,
	universeId: string,
	options: { chunkTokenBudget?: number; embeddingModel?: string; concurrency?: number } = {}
): Promise<IndexedCanon> {
	const resolved = await resolveOwnCanon(db, universeId, await resolveModel(db, 'embedding'));
	const embeddingModel = options.embeddingModel ?? resolved.embeddingModel;
	const { vectorSize, dataSourceId } = resolved;
	const embedder = await benchEmbedder(db, universeId);

	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			aliases: entity.aliases,
			type: entityKind.key,
			body: entity.body,
			updatedAt: entity.updatedAt
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(eq(entity.universeId, universeId));

	let chunks = 0;
	let entityPoints = 0;
	const queue = rows.values();
	const indexNext = async () => {
		for (const row of queue) {
			const result = await indexEntity(
				{ db, extractor: heuristicExtractor, embedder },
				{
					dataSourceId,
					universeId,
					entityId: row.id,
					entityName: row.name,
					body: row.body,
					entityUpdatedAt: row.updatedAt,
					entityType: row.type,
					// The same text `canon-save.ts`'s index engine builds, so what the bench measures
					// is what a save writes (issue #703).
					entityMatchText: matchTextFor({
						name: row.name,
						aliases: aliasTexts(row.aliases),
						context: { type: row.type, summary: oneLineSummary(row.body), sourceSentence: null }
					}),
					embeddingModel,
					vectorSize,
					...(options.chunkTokenBudget === undefined
						? {}
						: { chunkTokenBudget: options.chunkTokenBudget })
				}
			);
			if (!result) continue;
			chunks += result.chunkCount;
			if (result.entityPointWritten) entityPoints += 1;
		}
	};
	await Promise.all(Array.from({ length: options.concurrency ?? 1 }, indexNext));

	return { embeddingModel, chunks, entityPoints, vectorSize };
}
