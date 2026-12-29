/**
 * Ordering the passages a search found with a model that reads each against the question
 * (LOR-1894). The candidates and whether there are any are the retriever's business; this
 * only says which of them come first.
 */
import { rerank } from 'ai';
import type { Db } from '@canonry/db';
import {
	createRerankingModel,
	ModelNotConfiguredError,
	NO_TRAINING,
	resolveModel,
	withUsage,
	type GatewayCredentials,
	type ResolvedModel
} from '@canonry/ai';

/** A passage by its place in what was sent, and how well it answers the query, from 0 to 1. */
export interface Ranked {
	index: number;
	score: number;
}

/** The passages, the best first, or null when no model is configured to read them. Throws when
 * the call fails, takes too long or `signal` aborts it. Either way the search then keeps what it
 * had. */
export type Reranker = (
	query: string,
	passages: string[],
	signal?: AbortSignal
) => Promise<Ranked[] | null>;

/** A search waits this long for the order and no longer. */
export const RERANK_TIMEOUT_MS = 1500;

export interface GatewayRerankerDeps {
	db: Db;
	userId: string;
	universeId: string | null;
	credentials?: GatewayCredentials;
	timeoutMs?: number;
}

/** One gateway call, recorded in `model_call` as `search.rerank` at what the gateway billed
 * and zero credits. With no active `rerank` row it reads nothing. */
export function createGatewayReranker(deps: GatewayRerankerDeps): Reranker {
	return async (query, passages, signal) => {
		let model: ResolvedModel;
		try {
			model = await resolveModel(deps.db, 'rerank');
		} catch (error) {
			if (error instanceof ModelNotConfiguredError) return null;
			throw error;
		}
		const result = await withUsage(
			deps.db,
			model,
			{
				userId: deps.userId,
				universeId: deps.universeId,
				agent: 'loremaster',
				operation: 'search.rerank'
			},
			() =>
				rerank({
					model: createRerankingModel(model.provider, model.modelId, deps.credentials),
					query,
					documents: passages,
					providerOptions: NO_TRAINING,
					abortSignal: AbortSignal.any([
						AbortSignal.timeout(deps.timeoutMs ?? RERANK_TIMEOUT_MS),
						...(signal ? [signal] : [])
					]),
					// A retry would spend the time the search has.
					maxRetries: 0
				}),
			{
				extractUsage: (result) => ({
					// The AI SDK's result carries no usage of its own: the gateway's answer does.
					inputTokens:
						(result.response.body as { usage?: { tokens?: number } } | undefined)?.usage?.tokens ??
						0,
					providerCostUsd: Number(result.providerMetadata?.gateway?.cost ?? 0)
				})
			}
		);
		return result.ranking.map((entry) => ({ index: entry.originalIndex, score: entry.score }));
	};
}
