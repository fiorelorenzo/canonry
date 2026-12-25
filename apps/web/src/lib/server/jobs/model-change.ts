/**
 * LOR-1893: what finishes a change of embedding model, run on the backfill sweep's tick. A
 * universe is read with the model before for as long as it holds a point the active one has not
 * made (`servingEmbeddingModel`, `@canonry/indexing`). Entries are made again by the backfill
 * itself (B583); an imported page's points are made again here, from their own text, since nothing
 * reads a wiki twice. A universe with nothing owed loses its points of the model before.
 */
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import { eq, type Db } from '@canonry/db';
import { universe } from '@canonry/db/schema';
import {
	createGatewayEmbedder,
	embeddingDimensionsFor,
	type EmbeddingModelFactory
} from '@canonry/indexing';
import {
	assertEmbeddingWidth,
	deletePreviousPoints,
	embeddingModelKey,
	pagePointsOwed,
	previousEmbeddingModel,
	universesWithPreviousPoints,
	upsertLoreChunks
} from '@canonry/vector';

/** Page points made again per universe and tick: one gateway batch. */
export const PAGE_BATCH = 96;

export async function finishModelChange(
	db: Db,
	embeddingModelFactory: EmbeddingModelFactory,
	/** The one universe to finish. Only tests, which share a database, set it. */
	only?: string
): Promise<void> {
	let active;
	try {
		active = await resolveModel(db, 'embedding');
	} catch (err) {
		if (err instanceof ModelNotConfiguredError) return;
		throw err;
	}
	const model = embeddingModelKey(active);
	const owed = only ? [only] : await universesWithPreviousPoints(db, model);
	for (const universeId of owed) {
		const scope = { universeId, model };
		// One universe that cannot be finished is not the others' problem, and stays readable
		// with the model before until it can.
		try {
			const pages = await pagePointsOwed(db, scope, PAGE_BATCH);
			if (pages.length === 0) {
				if (!(await previousEmbeddingModel(db, scope))) await deletePreviousPoints(db, scope);
				continue;
			}
			const [row] = await db
				.select({ userId: universe.ownerUserId })
				.from(universe)
				.where(eq(universe.id, universeId));
			if (!row) continue;
			const embed = createGatewayEmbedder({
				db,
				model: { ...active, model: embeddingModelFactory(active) },
				userId: row.userId,
				universeId,
				operation: 'index.wiki.embed'
			});
			const vectors = await embed(pages.map((page) => page.payload.text));
			assertEmbeddingWidth(vectors, model, embeddingDimensionsFor(active.provider, active.modelId));
			await upsertLoreChunks(
				db,
				model,
				pages.map((page, i) => ({ ...page, vector: vectors[i]! }))
			);
		} catch (err) {
			console.error(
				JSON.stringify({
					event: 'embedding_model_change_failed',
					universeId,
					message: err instanceof Error ? `${err.name}: ${err.message}` : String(err)
				})
			);
		}
	}
}
