// Public surface of @canonry/vector (SPEC.md §11.3): the vectors in Canonry's own Postgres,
// with `pgvector`. Every read names a universe and an embedding model.

export {
	assertEmbeddingWidth,
	embeddingModelKey,
	type Executor,
	type VectorScope
} from './scope.js';

export {
	upsertLoreChunks,
	queryLore,
	queryLoreLegs,
	deleteLorePage,
	countLorePoints,
	findPageUpdatedAt,
	hasLorePoints,
	previousEmbeddingModel,
	universesWithPreviousPoints,
	pagePointsOwed,
	deletePreviousPoints,
	urlMatchesPattern,
	type LoreChunk,
	type LoreChunkPayload,
	type LorePage,
	type LorePointKind,
	type LoreQuery,
	type LegsQuery,
	type LoreLegHits,
	type LoreHit
} from './lore.js';

export {
	findNearestPrompt,
	recordPrompt,
	type PromptQuery,
	type PromptHit,
	type PromptPoint
} from './prompts.js';
