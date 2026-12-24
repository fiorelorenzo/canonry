/**
 * What no read of this package can do without (SPEC.md §11.3): a universe and an embedding
 * model. One table holds every world's vectors and those of every model that ever wrote, so
 * the two are the whole of what keeps them apart.
 */
import type { Db } from '@canonry/db';
import { sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { ResolvedModel } from '@canonry/ai';

export interface VectorScope {
	universeId: string;
	/** `embeddingModelKey` of the model that made the vectors asked about. */
	model: string;
}

/**
 * **The provider is the owner of the weights, never the endpoint that served them.** For
 * `alibaba/qwen3-embedding-4b` that is `alibaba`, whoever the gateway routes to: the same
 * open weights give interchangeable vectors (measured: repeated calls agree to a
 * self-similarity of 0.99989), and keying on the endpoint would force a re-index on every
 * change of host.
 */
export const embeddingModelKey = (model: Pick<ResolvedModel, 'provider' | 'modelId'>): string =>
	`${model.provider}/${model.modelId}`;

/** A transaction or the database itself. */
export type Executor = Pick<Db, 'select' | 'insert' | 'delete'>;

/** Cosine similarity of a stored column to `vector`, which is sent once, as a parameter cast
 * straight to `halfvec`: through `::text` a generic plan parses it again on every row. */
export const similarity = (column: AnyColumn, vector: number[]): SQL<number> =>
	sql<number>`1 - (${column} <=> ${`[${vector.join(',')}]`}::halfvec)`;

/** The columns take any width, and vectors of another width than the model's would be stored
 * beside the right ones and make every search of that universe fail: refused before they are
 * written. */
export function assertEmbeddingWidth(vectors: number[][], model: string, width: number): void {
	const wrong = vectors.find((vector) => vector.length !== width);
	if (wrong) {
		throw new Error(`${model} answered a ${wrong.length}-dimension vector, not ${width}`);
	}
}
