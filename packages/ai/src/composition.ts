/**
 * The composition root: turning the `(provider, modelId)` pair `model_config` stores into a
 * real AI SDK model.
 *
 * On Vercel AI Gateway this is almost nothing, which is the point. A model is addressed by the
 * slug `provider/model` and the gateway resolves it, so the per-provider factory table this
 * file used to carry for Cloudflare (one `create*` import per vendor, plus the `CF_TEMP_TOKEN`
 * placeholder that had to be stripped before the request left) is gone. Adding a provider is
 * now a row in `model_config`, not a code change.
 *
 * What is deliberately kept is the loud failure. `KNOWN_PROVIDERS` still exists and is still
 * validated, because the admin panel offers it as a select and because an unknown provider
 * should be refused where a human can see it rather than becoming a 404 from the gateway in the
 * middle of a GM's save. The list is what this gateway can actually route, not everything the
 * gateway supports.
 */
import {
	wrapLanguageModel,
	type EmbeddingModel,
	type LanguageModel,
	type RerankingModel
} from 'ai';
import { createGateway, type GatewayCredentials } from './gateway.js';
import { ownKeyModel } from './own-key.js';
import type { ReasoningLevel, ResolvedModel } from './models.js';

/**
 * Providers this build will construct a model for. The gateway would route many more; this list is
 * the guardrail on what an admin can select at `/admin/models`, so a typo cannot point a purpose at
 * a model nobody has evaluated.
 *
 * `alibaba` is here for **embeddings**, and specifically for `qwen3-embedding-4b`: open weights
 * under Apache-2.0, measured as the only candidate whose retrieval does not degrade when the
 * question switches language (see `packages/indexing/src/models.ts` for the table). It is not a
 * text-model candidate; nothing here has evaluated Qwen for the Loremaster's prose.
 *
 * `mistral` is the mirror case, present for text only and deliberately not an embedding candidate:
 * `mistral-embed` is English-only per Mistral's own documentation, and our own measurement has it
 * losing 0.323 MRR when the question turns Italian, the worst of anything tested.
 */
const TEXT_PROVIDERS = [
	'openai',
	'anthropic',
	'google',
	'groq',
	'mistral',
	'xai',
	'alibaba'
] as const;

/** Routed for reranking alone (LOR-1894): no other call of this product goes to Voyage. */
const RERANK_PROVIDERS = ['voyage'] as const;

/** Writing out a played session alone (LOR-1321): Microsoft serves no text model here. */
const TRANSCRIPTION_PROVIDERS = ['microsoft'] as const;

export const KNOWN_PROVIDERS = [
	...TEXT_PROVIDERS,
	...RERANK_PROVIDERS,
	...TRANSCRIPTION_PROVIDERS
] as const;

export type KnownProvider = (typeof KNOWN_PROVIDERS)[number];

/** The providers that serve a purpose: what `/admin/models` offers for it and what a model is
 * built from. */
export function providersFor(purpose: string): readonly string[] {
	if (purpose === 'transcription') return TRANSCRIPTION_PROVIDERS;
	return purpose === 'rerank' ? RERANK_PROVIDERS : TEXT_PROVIDERS;
}

export class UnknownProviderError extends Error {
	constructor(provider: string, known: readonly string[] = TEXT_PROVIDERS) {
		super(
			`model_config names provider "${provider}", which this build does not route here. ` +
				`Known providers: ${known.join(', ')}. Add it to the lists behind KNOWN_PROVIDERS in ` +
				`packages/ai/src/composition.ts rather than working around it at the call site, so the ` +
				`admin panel's own select and this check keep agreeing.`
		);
		this.name = 'UnknownProviderError';
	}
}

function slug(provider: string, modelId: string, purpose = 'text'): string {
	const known = providersFor(purpose);
	if (!known.includes(provider)) throw new UnknownProviderError(provider, known);
	// The gateway addresses models as `provider/model`. A modelId that already carries its own
	// provider prefix is passed through rather than doubled: `model_config` rows written against
	// the gateway's own catalogue often hold the full slug, and `openai/openai/gpt-...` is a 404
	// nobody enjoys debugging.
	return modelId.includes('/') ? modelId : `${provider}/${modelId}`;
}

/** `model`, asking for `level` on every call that does not ask for a level of its own
 * (LOR-2013). The gateway translates the level into each provider's own setting. Without a level
 * the model is returned as it is. */
export function withReasoning<M extends Extract<LanguageModel, { specificationVersion: 'v4' }>>(
	model: M,
	level: ReasoningLevel | undefined
): Extract<LanguageModel, { specificationVersion: 'v4' }> {
	if (!level) return model;
	return wrapLanguageModel({
		model,
		middleware: {
			specificationVersion: 'v4',
			transformParams: async ({ params }) => ({
				...params,
				reasoning: params.reasoning ?? level
			})
		}
	});
}

/**
 * Builds the language model a `model_config` row names, with the reasoning level its params
 * carry.
 *
 * This is the function every package's injected `ModelFactory` seam expects:
 * `packages/copilot`'s `models.ts`, `packages/import`'s `DbModelSelector`,
 * `packages/indexing`'s extraction pass and `packages/warm`'s generators all take a factory of
 * this shape, so wiring production is passing this in and nothing else changes.
 *
 * A user's own provider key is not a parameter. The model sends the key of the account the call
 * is billed to when it has one (`own-key.ts`), so the same object serves a call on our key and
 * one on the user's.
 */
export function createLanguageModel(
	{ provider, modelId, params }: Pick<ResolvedModel, 'provider' | 'modelId' | 'params'>,
	credentials?: GatewayCredentials
): LanguageModel {
	const model = createGateway(credentials).languageModel(slug(provider, modelId));
	return ownKeyModel(withReasoning(model, params.reasoning), provider, modelId);
}

/**
 * What every Voyage call asks of the gateway (LOR-1894). Voyage's own terms allow training on content
 * unless opted out, and the gateway lists its models as no-training under Vercel's agreement
 * (`has_no_training`): asking for it makes a call fail rather than leak if that ever changes.
 */
export const NO_TRAINING = { gateway: { disallowPromptTraining: true } } as const;

/** The reranking model a `model_config` row names, for the `rerank` purpose. The caller sends
 * `NO_TRAINING` with each call: the AI SDK wraps no reranking model with default settings. */
export function createRerankingModel(
	provider: string,
	modelId: string,
	credentials?: GatewayCredentials
): RerankingModel {
	return createGateway(credentials).rerankingModel(slug(provider, modelId, 'rerank'));
}

/**
 * Builds the embedding model a `model_config` row names, for the `embedding` purpose.
 *
 * This had no counterpart at all under the previous gateway, which is why retrieval was still
 * running on a bag-of-words hash while SPEC.md §17 promised that an Italian question finds an
 * English chunk. The gateway routes `google/gemini-embedding-001`, the model that promise was
 * written against, so the claim is now testable rather than inferred from a leaderboard.
 */
export function createEmbeddingModel(
	provider: string,
	modelId: string,
	credentials?: GatewayCredentials
): EmbeddingModel {
	// `embeddingModel`, not the deprecated `textEmbeddingModel` alias.
	return createGateway(credentials).embeddingModel(slug(provider, modelId));
}
