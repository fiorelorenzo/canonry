/**
 * The similarity caches of `@canonry/media` (#67, #68) in `prompt_point`: the vector of a
 * prompt that was paid for, and the media it made. Read like every other vector here, by
 * universe and embedding model, plus the kind of media asked for.
 */
import { and, desc, eq, sql } from 'drizzle-orm';
import { promptPoint } from '@canonry/db/schema';
import { assertEmbeddingWidth, similarity, type Executor, type VectorScope } from './scope.js';

export interface PromptQuery extends VectorScope {
	/** The image feature, or `audio-loop` / `audio-once`. */
	kind: string;
	/** When named, only prompts whose pictures were drawn at this shape match (#366). */
	aspectRatio?: string | undefined;
	vector: number[];
	scoreThreshold: number;
}

export interface PromptHit {
	pointId: string;
	score: number;
	mediaAssetIds: string[];
}

/** The nearest prompt at or above the threshold, or null. */
export async function findNearestPrompt(
	db: Executor,
	query: PromptQuery
): Promise<PromptHit | null> {
	const [best] = await db
		.select({
			pointId: promptPoint.id,
			score: similarity(promptPoint.embedding, query.vector).as('score'),
			mediaAssetIds: promptPoint.mediaAssetIds
		})
		.from(promptPoint)
		.where(
			and(
				eq(promptPoint.universeId, query.universeId),
				eq(promptPoint.embeddingModel, query.model),
				eq(promptPoint.kind, query.kind),
				query.aspectRatio ? eq(promptPoint.aspectRatio, query.aspectRatio) : undefined
			)
		)
		.orderBy(desc(sql`score`), promptPoint.id)
		.limit(1);
	return best && best.score >= query.scoreThreshold ? best : null;
}

export interface PromptPoint extends VectorScope {
	pointId: string;
	kind: string;
	aspectRatio?: string | undefined;
	vector: number[];
	/** The model's width, which `vector` has to have. */
	vectorSize: number;
	mediaAssetIds: string[];
}

export async function recordPrompt(db: Executor, point: PromptPoint): Promise<void> {
	assertEmbeddingWidth([point.vector], point.model, point.vectorSize);
	await db.insert(promptPoint).values({
		id: point.pointId,
		embeddingModel: point.model,
		universeId: point.universeId,
		kind: point.kind,
		aspectRatio: point.aspectRatio ?? null,
		mediaAssetIds: point.mediaAssetIds,
		embedding: point.vector
	});
}
