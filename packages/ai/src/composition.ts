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
	defaultEmbeddingSettingsMiddleware,
	wrapEmbeddingModel,
	type EmbeddingModel,
	type LanguageModel
} from 'ai';
import { createGateway, type GatewayCredentials } from './gateway.js';
import { ownKeyModel } from './own-key.js';

/**
 * Providers this build will construct a model for. The gateway would route many more; this list is
 * the guardrail on what an admin can select at `/admin/models`, so a typo cannot point a purpose at
 * a model nobody has evaluated.
 *
 * `voyage` is here for **embeddings**, `voyage-4-large` (LOR-1893; see
 * `packages/indexing/src/models.ts`), and its rerankers. `alibaba` stays for the embedding model
 * before it, `qwen3-embedding-4b`, whose points are still read while a universe is indexed again.
 * Neither is a text-model candidate, and neither is offered as a GM's own key.
 *
 * `mistral` is the mirror case, present for text only and deliberately not an embedding candidate:
 * `mistral-embed` is English-only per Mistral's own documentation, and our own measurement has it
 * losing 0.323 MRR when the question turns Italian, the worst of anything tested.
 */
export const KNOWN_PROVIDERS = [
	'openai',
	'anthropic',
	'google',
	'groq',
	'mistral',
	'xai',
	'alibaba',
	'voyage'
] as const;

export type KnownProvider = (typeof KNOWN_PROVIDERS)[number];

/** Narrows an arbitrary string (a form field, a `model_config` row written before a provider was
 * removed) to a provider this build can actually construct. The widening on the array is what
 * lets a `readonly` tuple's `includes` take a plain string at all; the check itself is real, so
 * an unknown provider is rejected rather than asserted away. */
export function isKnownProvider(value: string): value is KnownProvider {
	const known: readonly string[] = KNOWN_PROVIDERS;
	return known.includes(value);
}

export class UnknownProviderError extends Error {
	constructor(provider: string) {
		super(
			`model_config names provider "${provider}", which this build does not route. ` +
				`Known providers: ${KNOWN_PROVIDERS.join(', ')}. Add it to KNOWN_PROVIDERS in ` +
				`packages/ai/src/composition.ts rather than working around it at the call site, so the ` +
				`admin panel's own select and this check keep agreeing.`
		);
		this.name = 'UnknownProviderError';
	}
}

function slug(provider: string, modelId: string): string {
	if (!(KNOWN_PROVIDERS as readonly string[]).includes(provider)) {
		throw new UnknownProviderError(provider);
	}
	// The gateway addresses models as `provider/model`. A modelId that already carries its own
	// provider prefix is passed through rather than doubled: `model_config` rows written against
	// the gateway's own catalogue often hold the full slug, and `openai/openai/gpt-...` is a 404
	// nobody enjoys debugging.
	return modelId.includes('/') ? modelId : `${provider}/${modelId}`;
}

/**
 * Builds the language model a `model_config` row names.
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
	provider: string,
	modelId: string,
	credentials?: GatewayCredentials
): LanguageModel {
	const model = createGateway(credentials).languageModel(slug(provider, modelId));
	return ownKeyModel(model, provider, modelId);
}

/**
 * What every Voyage call asks of the gateway. Voyage's own terms allow training on content
 * unless opted out, and the gateway lists its models as no-training under Vercel's agreement
 * (`has_no_training`): asking for it makes a call fail rather than leak if that ever changes.
 */
export const NO_TRAINING = { gateway: { disallowPromptTraining: true } } as const;

/** Which side of a search a text is: Voyage embeds a question and a passage differently. */
export type EmbeddingSide = 'query' | 'document';

/**
 * Builds the embedding model a `model_config` row names, for the `embedding` purpose. `side`
 * says whether what it embeds is a question or a passage, for a model that asks; a comparison of
 * two texts of one kind leaves it out.
 */
export function createEmbeddingModel(
	provider: string,
	modelId: string,
	credentials?: GatewayCredentials,
	side?: EmbeddingSide
): EmbeddingModel {
	// `embeddingModel`, not the deprecated `textEmbeddingModel` alias.
	const model = createGateway(credentials).embeddingModel(slug(provider, modelId));
	if (provider !== 'voyage') return model;
	return wrapEmbeddingModel({
		model,
		middleware: defaultEmbeddingSettingsMiddleware({
			settings: {
				providerOptions: {
					...NO_TRAINING,
					...(side && { voyage: { inputType: side } })
				}
			}
		})
	});
}
