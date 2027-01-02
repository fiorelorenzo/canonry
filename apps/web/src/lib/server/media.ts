/**
 * Shared server-side singletons for the entry media UI and /admin/models (#64-#67, #70,
 * #71). One process-lifetime instance each, same reasoning as #lib/server/db.ts: a route
 * loader or action imports these rather than constructing its own provider, storage or
 * concurrency limiter per request.
 *
 * The image provider is always the real gateway one - never a fake wired in behind an env
 * switch. A request throws MissingGatewayEnvError until AI_GATEWAY_API_KEY is configured.
 */
import { embeddingDimensionsFor } from '@canonry/indexing';
import { embeddingModelKey } from '@canonry/vector';
import { env } from '#lib/server/runtime-env.ts';
import { readGatewayCredentials, resolveModel, type GatewayCredentials } from '@canonry/ai';
import { identityGateway, modelFactory, useDevMockModel } from '#lib/server/copilot.ts';
import {
	ELEVENLABS_PROVIDER,
	ElevenLabsAudioProvider,
	FilesystemMediaStorage,
	GatewayImageProvider,
	GatewayEmbeddingProvider,
	hearsWords,
	LOCAL_SOUND_PROVIDER,
	LocalAudioProvider,
	ProviderLimiter,
	readElevenLabsApiToken,
	readMediaRoot,
	tinyWavBytes,
	type AudioProvider,
	type EmbeddingProvider,
	type ImageProvider,
	type MediaStorage,
	type SimilarityCacheDeps
} from '@canonry/media';
import { db } from './db';

let storage: MediaStorage | undefined;

export function mediaStorage(): MediaStorage {
	if (!storage) storage = new FilesystemMediaStorage(readMediaRoot(env));
	return storage;
}

let limiter: ProviderLimiter | undefined;

function providerLimiter(): ProviderLimiter {
	if (!limiter) limiter = new ProviderLimiter();
	return limiter;
}

function gatewayCredentials(): GatewayCredentials {
	return readGatewayCredentials(env);
}

export function imageProvider(): ImageProvider {
	return new GatewayImageProvider({
		db: db(),
		credentials: gatewayCredentials(),
		limiter: providerLimiter(),
		agent: 'media'
	});
}

/** Whether sounds are made by the sound worker on our own server (LOR-2292), not ElevenLabs. */
export function localSoundOn(): boolean {
	return env.LOCAL_SOUND === 'on';
}

/** Who a new sound is made by, which is also whose own key could pay for it. */
export function soundProviderName(): string {
	return localSoundOn() ? LOCAL_SOUND_PROVIDER : ELEVENLABS_PROVIDER;
}

/** The dev mock model (`COPILOT_DEV_MOCK_MODEL=1`) stands in for ElevenLabs too: a tone and
 * no request, held and charged as a real sound is, so a dev box needs no key. */
export function audioProvider(): AudioProvider {
	const deps = { db: db(), limiter: providerLimiter(), agent: 'media' as const };
	if (localSoundOn()) {
		return new LocalAudioProvider({
			db: deps.db,
			agent: deps.agent,
			hearsWords: async (audio, { userId, universeId }) => {
				if (useDevMockModel) return false;
				const cheap = await resolveModel(deps.db, 'cheap');
				const languageModel = () => identityGateway(modelFactory(cheap));
				return hearsWords({ db: deps.db, languageModel, audio, userId, universeId });
			}
		});
	}
	return new ElevenLabsAudioProvider(
		useDevMockModel
			? {
					...deps,
					elevenLabsApiToken: 'dev-mock',
					synthesize: async ({ prompt }) => ({
						output: {
							bytes: tinyWavBytes({ frequencyHz: 220 + prompt.length * 5, durationSeconds: 3 }),
							mimeType: 'audio/wav'
						},
						providerCredits: 0
					})
				}
			: { ...deps, elevenLabsApiToken: readElevenLabsApiToken(env) }
	);
}

/** GatewayEmbeddingProviderDeps carries userId/universeId because @canonry/ai's withUsage
 * needs them for cost attribution even at 0 credits - a fresh instance per request (built
 * here, not memoised like the other singletons) is the only way those two fields are
 * ever the actual request's, not stale from whichever request built a shared instance. */
export function embeddingProviderFor(userId: string, universeId: string | null): EmbeddingProvider {
	return new GatewayEmbeddingProvider({
		db: db(),
		credentials: gatewayCredentials(),
		userId,
		universeId,
		agent: 'media',
		operation: 'media.similarity_check'
	});
}

/** The similarity cache compares a prompt only with prompts the same model embedded, so the
 * model is read from `model_config` and not from the environment (SPEC.md §9). */
export async function similarityDeps(): Promise<SimilarityCacheDeps> {
	const model = await resolveModel(db(), 'embedding');
	return {
		db: db(),
		model: embeddingModelKey(model),
		vectorSize: embeddingDimensionsFor(model.provider, model.modelId)
	};
}
