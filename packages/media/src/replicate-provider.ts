/**
 * Pictures straight from Replicate (#66, #70). The product draws through the gateway now
 * (`provider.ts`, LOR-2265); this stays for the bench's sweeps of Replicate models.
 */
import { generateImage, type ModelCallAgent, type ResolvedModel } from '@canonry/ai';
import type { Db } from '@canonry/db';
import { assertAspectRatioSupported } from './aspect-ratio.js';
import { ProviderLimiter } from './concurrency.js';
import type { GeneratedImage } from './provider.js';

export interface ReplicateGenerateInput {
	prompt: string;
	model: ResolvedModel;
	count: number;
	userId: string;
	universeId: string;
	operation: string;
	/** Replicate's own `aspect_ratio` value. Comes from the feature's `image_model_config`
	 * row (`params.aspectRatio`, #332), except in the bench, which sweeps one arm per shape
	 * and passes its own. Omitted means "leave the model's default alone"; supplied, it is
	 * checked against the model's own enum before submission and never quietly dropped. */
	aspectRatio?: string;
	/** Retry safety (SPEC.md §15/#88): threaded through to generateImage/withQuota so a
	 * retried submission is charged once. Omit when there is no retry path. */
	idempotencyKey?: string;
}

/** Pulls the image URL(s) out of a Replicate prediction's `output`, which is either one
 * string (most single-image models, including the seeded prunaai/p-image) or an array of
 * strings (batch models, including the seeded black-forest-labs/flux-schnell). Exported
 * so this URL-shape handling - the part of the Replicate path that needs no credential to
 * exercise - has its own direct unit test, independent of the network call around it. */
export function predictionImageUrls(prediction: { output?: unknown }): string[] {
	const output = prediction.output;
	if (typeof output === 'string') return [output];
	if (Array.isArray(output))
		return output.filter((item): item is string => typeof item === 'string');
	return [];
}

async function downloadImage(url: string): Promise<GeneratedImage> {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`failed to download generated image (status ${response.status})`);
	}
	const mimeType = response.headers.get('content-type') ?? 'image/png';
	const bytes = new Uint8Array(await response.arrayBuffer());
	return { bytes, mimeType };
}

export interface ReplicateImageProviderDeps {
	db: Db;
	replicateApiToken: string;
	limiter: ProviderLimiter;
	agent: ModelCallAgent;
	/** Test-only override of the Replicate API host, pointed at a local HTTP double, and
	 * threaded straight through to `generateImage`, which documents the same seam. Production
	 * never sets it. It exists because what this class is responsible for is the shape of the
	 * prediction input, and the only honest way to assert what it sends is to read the request
	 * body off the wire (#332: a provider that silently drops `aspect_ratio` is this bug). */
	baseUrl?: string;
}

/**
 * The real path (#66, #70). Submits the prediction through @canonry/ai's generateImage
 * (direct Replicate call, quota check and charging, model_call recording - all unchanged
 * from that package's own tests), gated by the 'replicate' concurrency slot from
 * ProviderLimiter, then downloads the resulting image bytes.
 *
 * The download happens *outside* the semaphore's slot on purpose: the prediction has
 * already finished (generateImage sends `Prefer: wait`), so fetching the resulting file
 * from Replicate's CDN is a second, unrelated network call that should not hold a
 * prediction slot hostage while a CDN serves bytes.
 */
export class ReplicateImageProvider {
	constructor(private readonly deps: ReplicateImageProviderDeps) {}

	async generate(input: ReplicateGenerateInput): Promise<GeneratedImage[]> {
		// Before the slot, before the charge: a ratio the model does not accept is a
		// configuration error, and the alternative to throwing is Replicate falling back to
		// its own default and returning a picture of the wrong shape that nothing flags
		// (#332). Costs nothing to check and cannot be reached by a retry loop.
		assertAspectRatioSupported(input.model.modelId, input.aspectRatio);

		const prediction = await this.deps.limiter.run('replicate', () =>
			generateImage({
				db: this.deps.db,
				model: input.model,
				replicateApiToken: this.deps.replicateApiToken,
				input: {
					prompt: input.prompt,
					num_outputs: input.count,
					...(input.aspectRatio ? { aspect_ratio: input.aspectRatio } : {})
				},
				userId: input.userId,
				universeId: input.universeId,
				agent: this.deps.agent,
				operation: input.operation,
				...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
				...(this.deps.baseUrl ? { baseUrl: this.deps.baseUrl } : {})
			})
		);

		const urls = predictionImageUrls(prediction);
		if (urls.length === 0) {
			throw new Error(`Replicate prediction "${prediction.id}" returned no image output`);
		}
		return Promise.all(urls.slice(0, input.count).map(downloadImage));
	}
}
