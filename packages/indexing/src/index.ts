// Public surface of @canonry/indexing (SPEC.md §7, §11.3, §11.4, issues #58/#62).

export { wikitextToPlainText } from './wikitext.js';

export {
	chunkWikiPage,
	estimateTokens,
	DEFAULT_CHUNK_TOKEN_BUDGET,
	type WikiChunk,
	type ChunkWikiPageOptions
} from './chunking.js';

export { chunkPointId, entityPointId } from './point-id.js';

export {
	createGatewayReranker,
	RERANK_TIMEOUT_MS,
	type Ranked,
	type Reranker,
	type GatewayRerankerDeps
} from './rerank.js';

export type { ResolvedEmbeddingModel, EmbeddingModelFactory } from './models.js';
export {
	RECOMMENDED_EMBEDDING_MODEL,
	embeddingDimensionsFor,
	UnknownEmbeddingDimensionsError
} from './models.js';

export {
	heuristicExtractor,
	type ChunkExtractor,
	type ChunkMetadata,
	type ExtractionInput
} from './extraction.js';

export {
	createGatewayEmbedder,
	hashingEmbedder,
	type Embedder,
	type GatewayEmbedderDeps
} from './embedding.js';

export {
	indexDataSource,
	type WikiClient,
	type WikiPage,
	type IndexDataSourceDeps,
	type IndexDataSourceOptions,
	type IndexDataSourceResult,
	type IndexPageOutcome
} from './pipeline.js';

export {
	answeringHits,
	tableQueryAsSent,
	TABLE_RERANK_TIMEOUT_MS,
	TABLE_SEARCH_CANDIDATES,
	TABLE_SEARCH_JUDGED,
	TABLE_SEARCH_JUDGED_RULES,
	TABLE_SEARCH_MIN_RELEVANCE,
	TABLE_SEARCH_ROWS
} from './table-query.js';

export {
	retrieveForUniverse,
	searchLore,
	searchNearest,
	fuseHits,
	passageOf,
	DEFAULT_TOP_K,
	DEFAULT_THRESHOLD,
	KEYWORD_THRESHOLD,
	RRF_K,
	type RetrievalHit,
	type SearchLoreOptions,
	type SearchNearestOptions,
	type LoreLegs,
	type FuseOptions,
	type RetrieveForUniverseOptions
} from './retriever.js';

export {
	indexEntity,
	resolveOwnCanon,
	entityLoreUrl,
	type IndexEntityDeps,
	type IndexEntityOptions,
	type IndexEntityResult,
	type OwnCanon
} from './entity-pipeline.js';

export {
	chunkRulesPage,
	rulesBlocks,
	type RulesBlock,
	type RulesChunk,
	type RulesUnit
} from './rules-text.js';

export { indexRulesPage, type IndexRulesPageDeps } from './rules-pipeline.js';
