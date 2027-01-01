/**
 * LOR-1265: writing out what was said. One interface, so that an EU account (Azure Speech serves
 * the same MAI model with EU processing) can replace the gateway without the pipeline noticing.
 * `docs/models.md`, "a played evening", is the record of the model choice.
 */
import { z } from 'zod';
import { createGateway, type GatewayCredentials } from './gateway.js';
import type { ResolvedModel } from './models.js';

export interface TranscribedWord {
	text: string;
	/** Seconds from the start of the audio that was sent. */
	start: number;
	end: number;
	/** The transcriber's own label of the voice, when it was asked to separate voices. */
	speaker?: string | undefined;
}

export interface TranscriptionRequest {
	audio: Uint8Array;
	mediaType: string;
	/** The names the transcriber should know: entry names, aliases, the players. */
	vocabulary: readonly string[];
	/** Separate the voices: for one microphone, never for a voice's own track. */
	separateVoices: boolean;
	signal?: AbortSignal | undefined;
}

export interface Transcription {
	words: TranscribedWord[];
	/** What the provider billed, in USD. */
	costUsd: number;
}

export interface TranscriptionProvider {
	readonly provider: string;
	readonly modelId: string;
	transcribe(request: TranscriptionRequest): Promise<Transcription>;
}

export class TranscriptionFailedError extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = 'TranscriptionFailedError';
	}
}

/** The most names MAI takes. */
const MAX_PHRASES = 10_000;

const metadata = z.looseObject({
	gateway: z.looseObject({ cost: z.string().optional() }).optional(),
	azure: z.looseObject({
		phrases: z.array(
			z.looseObject({
				speaker: z.number().nullish(),
				words: z
					.array(
						z.looseObject({
							text: z.string(),
							offsetMilliseconds: z.number(),
							durationMilliseconds: z.number().nullish()
						})
					)
					.nullish()
			})
		)
	})
});

/** MAI-Transcribe through the gateway. Every call refuses training on the audio and asks for zero
 * data retention: a model or route that cannot keep both is refused by the gateway, and the call
 * fails. There is no fallback model: the study found none that keeps both and times its words. */
export function gatewayTranscriber(
	model: Pick<ResolvedModel, 'provider' | 'modelId'>,
	credentials?: GatewayCredentials
): TranscriptionProvider {
	return {
		provider: model.provider,
		modelId: model.modelId,
		async transcribe(request) {
			const transcriber = createGateway(credentials).transcription(model.modelId);
			let result;
			try {
				result = await transcriber.doGenerate({
					audio: request.audio,
					mediaType: request.mediaType,
					...(request.signal ? { abortSignal: request.signal } : {}),
					providerOptions: {
						azure: {
							diarization: { enabled: request.separateVoices },
							timestamps: 'word',
							...(request.vocabulary.length > 0
								? { phraseList: { phrases: request.vocabulary.slice(0, MAX_PHRASES) } }
								: {})
						},
						gateway: { disallowPromptTraining: true, zeroDataRetention: true }
					}
				});
			} catch (error) {
				throw new TranscriptionFailedError(
					`${model.modelId} did not answer: ${error instanceof Error ? error.message : String(error)}`,
					{ cause: error }
				);
			}
			const parsed = metadata.safeParse(result.providerMetadata);
			if (!parsed.success) {
				// Silence comes back with no phrases; text with no phrases is an answer we cannot time.
				if (result.text.trim() === '') return { words: [], costUsd: 0 };
				throw new TranscriptionFailedError(`${model.modelId} answered without timed words`);
			}
			const words = parsed.data.azure.phrases.flatMap((phrase) => {
				const speaker = phrase.speaker == null ? undefined : String(phrase.speaker);
				return (phrase.words ?? []).map((word) => ({
					text: word.text,
					start: word.offsetMilliseconds / 1000,
					end: (word.offsetMilliseconds + (word.durationMilliseconds ?? 0)) / 1000,
					...(speaker === undefined ? {} : { speaker })
				}));
			});
			return { words, costUsd: Number(parsed.data.gateway?.cost ?? 0) };
		}
	};
}
