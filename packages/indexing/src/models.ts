/**
 * Model seam for the indexing pipeline's two LLM-backed steps (SPEC.md §7/§11.3): a
 * metadata extraction pass per chunk, and batch embedding. Both take an already
 * gateway-wrapped AI SDK model object, never a provider string - the mapping from
 * `model_config`'s provider/modelId to an actual `ai-gateway-provider` factory belongs to
 * the composition root that wires a real indexing run together, the same boundary
 * packages/import's `GatewayDriver` draws for its own `ModelSelector` (its provider
 * mapping "does not exist anywhere in @canonry/ai yet either", per that file's own
 * comment) - packages/indexing does not reinvent that seam differently.
 */
import type { EmbeddingModel, LanguageModel } from 'ai';
import type { ResolvedModel } from '@canonry/ai';

export type ResolvedExtractionModel = ResolvedModel & { model: LanguageModel };
export type ResolvedEmbeddingModel = ResolvedModel & { model: EmbeddingModel };

/** Maps a `resolveModel(db, 'embedding')` result onto a real, callable AI SDK embedding
 * model - the embedding-purpose sibling of `@canonry/copilot`'s `ModelFactory`
 * (`(resolved: ResolvedModel) => LanguageModel`), same seam idiom, for whichever caller
 * needs to construct a `ResolvedEmbeddingModel` for `createGatewayEmbedder` (issue #164:
 * the canon-save-job worker, injected once at queue construction so a test can swap in a
 * scripted embedder without a real gateway credential). */
export type EmbeddingModelFactory = (resolved: ResolvedModel) => EmbeddingModel;

/**
 * The embedding model is expensive to reverse: vectors of two models are never compared, so a
 * change indexes every world again (LOR-1893; `previousEmbeddingModel` keeps them searched with
 * the model before until it has).
 *
 * **Chosen: `voyage` / `voyage-4-large`, 1024 dimensions, told which side it embeds** (LOR-1226,
 * Lorenzo's decision of 2026-12-25 that closed weights are fine). An English question finds an
 * Italian entry among English text 85 times in 100 at the product's top-k, against 55 for
 * `alibaba/qwen3-embedding-4b` before it; the other directions tie (`docs/models.md`). Its weights
 * are closed; Voyage states that its open `voyage-4-nano` (Apache-2.0) shares the 4 series'
 * embedding space, so vectors the large model wrote are not stranded with it (not measured here:
 * nano is not on the gateway). Every call asks the gateway for no training on the text
 * (`NO_TRAINING`); Voyage offers no zero retention.
 *
 * A threshold does not transfer between models: each constant on a cosine scale says which model
 * it was derived with.
 */
export const RECOMMENDED_EMBEDDING_MODEL = {
	purpose: 'embedding',
	provider: 'voyage',
	modelId: 'voyage-4-large'
} as const;

/**
 * Output width per embedding model, because a vector of another width has to be refused before
 * it is stored: two widths under one model make every search of that universe fail
 * (`assertEmbeddingWidth`, `@canonry/vector`). Deliberately a lookup that throws on an unknown model rather than a
 * configurable default: an env var like `EMBEDDING_VECTOR_SIZE` cannot be kept in step with a
 * model that admins change from the database, and the two disagreeing is exactly the failure
 * this table prevents.
 *
 * Every number is the model's native output size, measured by embedding one string through the
 * gateway rather than read off a model card, because a card that documents Matryoshka truncation
 * often quotes the truncated figure. We request no truncation anywhere in this codebase.
 */
const EMBEDDING_DIMENSIONS: Readonly<Record<string, number>> = {
	'alibaba/qwen3-embedding-0.6b': 1024,
	'alibaba/qwen3-embedding-4b': 2560,
	'alibaba/qwen3-embedding-8b': 4096,
	'google/gemini-embedding-001': 3072,
	'google/text-multilingual-embedding-002': 768,
	'openai/text-embedding-3-large': 3072,
	'openai/text-embedding-3-small': 1536,
	'voyage/voyage-4-large': 1024
};

export class UnknownEmbeddingDimensionsError extends Error {
	constructor(provider: string, modelId: string) {
		super(
			`no known output dimensionality for embedding model ${provider}/${modelId}. ` +
				`Add it to EMBEDDING_DIMENSIONS in packages/indexing/src/models.ts: a collection created ` +
				`at the wrong width accepts no vectors from this model.`
		);
		this.name = 'UnknownEmbeddingDimensionsError';
	}
}

/** The vector width `model_config`'s current 'embedding' row implies. Throws rather than
 * guessing, so an unrecognised model fails at wiring time instead of at first upsert. */
export function embeddingDimensionsFor(provider: string, modelId: string): number {
	const dimensions = EMBEDDING_DIMENSIONS[`${provider}/${modelId}`];
	if (dimensions === undefined) throw new UnknownEmbeddingDimensionsError(provider, modelId);
	return dimensions;
}
