/**
 * The picture provider, behind an interface (#66, #70, LOR-2265). The real one draws through
 * the Vercel AI Gateway; the fake returns a small real PNG, so a test never fabricates a
 * generated picture.
 */
import {
	createGateway,
	NO_TRAINING,
	withQuota,
	type GatewayCredentials,
	type ModelCallAgent,
	type ResolvedModel
} from '@canonry/ai';
import type { Db } from '@canonry/db';
import { generateImage } from 'ai';
import { ProviderLimiter } from './concurrency.js';
import { pictureSize } from './aspect-ratio.js';

export interface GeneratedImage {
	bytes: Uint8Array;
	mimeType: string;
}

export interface GeneratedPicture extends GeneratedImage {
	/** The model that drew it: the row's, or its fallback when the gateway had no Muse. */
	model: ResolvedModel;
}

export interface ImageGenerateInput {
	prompt: string;
	model: ResolvedModel;
	/** The model to ask when the gateway says `model` is unavailable, and only then. */
	fallback?: ResolvedModel;
	userId: string;
	universeId: string;
	operation: string;
	/** `width:height` of the picture wanted. */
	aspectRatio: string;
	/** The picture to retouch, as JPEG. Absent for a new picture. */
	picture?: Uint8Array;
}

/** What is done with a picture once it has arrived: a retouch blends it, and it is stored. It
 * runs inside the charge, so a picture that could not be kept is not paid for. */
export type KeepPicture<T> = (picture: GeneratedPicture) => Promise<T>;

export interface ImageProvider {
	generate<T>(input: ImageGenerateInput, keep: KeepPicture<T>): Promise<T>;
}

/** The model's provider declined the words or the picture. Never answered by another model. */
export class PictureRefusedError extends Error {
	constructor(cause: unknown) {
		super('the picture model refused the request', { cause });
		this.name = 'PictureRefusedError';
	}
}

export class PictureTimeoutError extends Error {
	constructor(cause: unknown) {
		super('the picture model did not answer in time', { cause });
		this.name = 'PictureTimeoutError';
	}
}

/** Anything else that left no picture. */
export class PictureFailedError extends Error {
	constructor(cause: unknown) {
		super('the picture model gave no picture', { cause });
		this.name = 'PictureFailedError';
	}
}

/** The gateway addresses a model as `provider/model`; a row may hold either form. */
export function gatewaySlug(model: ResolvedModel): string {
	return model.modelId.includes('/') ? model.modelId : `${model.provider}/${model.modelId}`;
}

/** What is read off a thrown value, whatever it is. */
function failure(error: unknown): { name: string; message: string; statusCode?: number } {
	if (!(error instanceof Error)) return { name: '', message: '' };
	const { name, message } = error;
	return 'statusCode' in error && typeof error.statusCode === 'number'
		? { name, message, statusCode: error.statusCode }
		: { name, message };
}

/** Muse Image 2 answers a refusal with status 400 and this wording (read from the gateway on
 * 2027-01-01); the other words are what other image providers use for the same thing. */
const REFUSAL =
	/content (management )?policy|response was filtered|safety|moderation|not allowed|prohibited/i;

export function isRefusal(error: unknown): boolean {
	const { statusCode, message } = failure(error);
	return statusCode !== undefined && statusCode >= 400 && statusCode < 500
		? REFUSAL.test(message ?? '')
		: false;
}

/** The gateway saying it has no such model to offer just now, which alone earns the fallback. */
export function isUnavailable(error: unknown): boolean {
	const { name, statusCode } = failure(error);
	return name === 'GatewayModelNotFoundError' || statusCode === 503;
}

function asPictureError(error: unknown): unknown {
	if (isRefusal(error)) return new PictureRefusedError(error);
	const { name, statusCode } = failure(error);
	if (name === 'TimeoutError' || name === 'GatewayTimeoutError' || statusCode === 408) {
		return new PictureTimeoutError(error);
	}
	return new PictureFailedError(error);
}

/** A picture takes about six seconds at the median; past this it is given up. */
export const PICTURE_TIMEOUT_MS = 90_000;

export interface GatewayImageProviderDeps {
	db: Db;
	credentials: GatewayCredentials;
	limiter: ProviderLimiter;
	agent: ModelCallAgent;
	timeoutMs?: number;
}

/**
 * Draws through the gateway, one picture a call. `withQuota` holds the price before the call
 * and charges only a call that ends with a picture, so a refusal, a timeout or a failure gives
 * the credits back.
 */
export class GatewayImageProvider implements ImageProvider {
	constructor(private readonly deps: GatewayImageProviderDeps) {}

	async generate<T>(input: ImageGenerateInput, keep: KeepPicture<T>): Promise<T> {
		try {
			return await this.ask(input, input.model, keep);
		} catch (error) {
			if (!input.fallback || !(error instanceof PictureFailedError)) throw error;
			if (!isUnavailable(error.cause)) throw error;
			return this.ask(input, input.fallback, keep);
		}
	}

	private ask<T>(
		input: ImageGenerateInput,
		model: ResolvedModel,
		keep: KeepPicture<T>
	): Promise<T> {
		const { db, credentials, limiter, agent } = this.deps;
		// A picture that arrived was paid to its provider, whatever happens to it next.
		let arrived = false;
		return withQuota(
			db,
			model,
			{
				userId: input.userId,
				universeId: input.universeId,
				agent,
				operation: input.operation
			},
			async () => {
				let image: GeneratedImage;
				try {
					const result = await limiter.run('gateway', () =>
						generateImage({
							model: createGateway(credentials).imageModel(gatewaySlug(model)),
							prompt: input.picture
								? { text: input.prompt, images: [input.picture] }
								: input.prompt,
							size: pictureSize(input.aspectRatio),
							maxRetries: 0,
							abortSignal: AbortSignal.timeout(this.deps.timeoutMs ?? PICTURE_TIMEOUT_MS),
							providerOptions: {
								...NO_TRAINING,
								// BytePlus stamps a visible mark unless told not to.
								...(model.provider === 'bytedance' ? { bytedance: { watermark: false } } : {})
							}
						})
					);
					image = { bytes: result.image.uint8Array, mimeType: result.image.mediaType };
				} catch (error) {
					throw asPictureError(error);
				}
				arrived = true;
				return keep({ ...image, model });
			},
			{
				extractUsage: () => ({ images: 1 }),
				extractUsageOnError: () => (arrived ? { images: 1 } : {})
			}
		);
	}
}

/** A 1x1 transparent PNG - real magic number, real IHDR/IDAT/IEND chunks, decodable by any
 * image library, just not decorative. */
const TINY_PNG_BASE64 =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

export function tinyPngBytes(): Uint8Array {
	return Uint8Array.from(Buffer.from(TINY_PNG_BASE64, 'base64'));
}

/** Test double. Never touches the network; hands `picture` to `keep`, so the pipeline around a
 * retouch is exercised with real pixels. */
export class FakeImageProvider implements ImageProvider {
	public readonly calls: ImageGenerateInput[] = [];

	constructor(private readonly picture: GeneratedImage = fakePicture()) {}

	async generate<T>(input: ImageGenerateInput, keep: KeepPicture<T>): Promise<T> {
		this.calls.push(input);
		return keep({ ...this.picture, model: input.model });
	}
}

function fakePicture(): GeneratedImage {
	return { bytes: tinyPngBytes(), mimeType: 'image/png' };
}
