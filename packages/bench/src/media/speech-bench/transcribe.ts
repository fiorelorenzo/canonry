/**
 * Every transcriber of the study behind one shape: words with, where the model gives them, a time
 * and a speaker. Gateway models answer in `providerMetadata`, each maker its own way; Replicate
 * models in their output. A system says how it takes the world's names, or that it cannot.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { requireEnv } from '../../env.js';
import type { Money } from './money.js';

export interface Word {
	text: string;
	start?: number | undefined;
	speaker?: string | undefined;
}

export interface Transcript {
	words: Word[];
	/** Wall time of the request, upload included. */
	ms: number;
	usd: number;
	/** The audio's length, for the price per hour. */
	seconds: number;
}

export interface Request {
	file: string;
	seconds: number;
	language: 'it' | 'en';
	vocabulary: readonly string[] | null;
}

export interface System {
	id: string;
	/** False when the model has no way to be given the names, through the route measured. */
	vocabulary: boolean;
	speakers: boolean;
	transcribe(money: Money, request: Request): Promise<Transcript>;
}

const optional = <T extends z.ZodType>(schema: T) => schema.nullish();

function wordsOf(text: string, start?: number, speaker?: string): Word[] {
	return text
		.split(/\s+/)
		.filter((word) => word !== '')
		.map((word) => ({ text: word, start, speaker }));
}

const gatewayResponse = z.object({
	text: z.string(),
	segments: optional(z.array(z.object({ text: z.string(), startSecond: optional(z.number()) }))),
	providerMetadata: z.looseObject({
		gateway: z.object({ cost: z.string() }),
		elevenlabs: optional(
			z.looseObject({
				words: z.array(
					z.looseObject({
						text: z.string(),
						type: z.string(),
						start: optional(z.number()),
						speaker_id: optional(z.string())
					})
				)
			})
		),
		mistral: optional(
			z.looseObject({
				segments: optional(
					z.array(
						z.looseObject({
							text: z.string(),
							startSecond: optional(z.number()),
							speakerId: optional(z.string())
						})
					)
				)
			})
		),
		azure: optional(
			z.looseObject({
				phrases: z.array(
					z.looseObject({
						text: z.string(),
						offsetMilliseconds: optional(z.number()),
						speaker: optional(z.number()),
						words: optional(
							z.array(z.looseObject({ text: z.string(), offsetMilliseconds: optional(z.number()) }))
						)
					})
				)
			})
		),
		deepgram: optional(
			z.looseObject({
				speakerLabels: optional(
					z.array(
						z.looseObject({
							text: z.string(),
							startSecond: optional(z.number()),
							speaker: optional(z.number())
						})
					)
				)
			})
		)
	})
});

type GatewayResponse = z.infer<typeof gatewayResponse>;

function fromGateway(body: GatewayResponse): Word[] {
	const meta = body.providerMetadata;
	if (meta.elevenlabs) {
		return meta.elevenlabs.words
			.filter((word) => word.type === 'word')
			.map((word) => ({
				text: word.text,
				start: word.start ?? undefined,
				speaker: word.speaker_id ?? undefined
			}));
	}
	if (meta.mistral?.segments) {
		return meta.mistral.segments.flatMap((segment) =>
			wordsOf(segment.text, segment.startSecond ?? undefined, segment.speakerId ?? undefined)
		);
	}
	if (meta.azure) {
		return meta.azure.phrases.flatMap((phrase) => {
			const speaker = phrase.speaker == null ? undefined : String(phrase.speaker);
			if (!phrase.words) return wordsOf(phrase.text, undefined, speaker);
			return phrase.words.map((word) => ({
				text: word.text,
				start: word.offsetMilliseconds == null ? undefined : word.offsetMilliseconds / 1000,
				speaker
			}));
		});
	}
	if (meta.deepgram?.speakerLabels) {
		return meta.deepgram.speakerLabels.map((word) => ({
			text: word.text,
			start: word.startSecond ?? undefined,
			speaker: word.speaker == null ? undefined : String(word.speaker)
		}));
	}
	if (body.segments && body.segments.length > 0) {
		return body.segments.flatMap((segment) =>
			wordsOf(segment.text, segment.startSecond ?? undefined)
		);
	}
	return wordsOf(body.text);
}

/** A transient refusal (429, 5xx) waits and asks again: the key is shared with production. */
async function patiently(call: () => Promise<Response>): Promise<Response> {
	for (let attempt = 1; ; attempt++) {
		const response = await call();
		if ((response.status !== 429 && response.status < 500) || attempt === 4) return response;
		const after = Number(response.headers.get('retry-after'));
		await sleep((after || 8 * attempt) * 1000);
	}
}

function gateway(
	id: string,
	model: string,
	options: (request: Request) => Record<string, unknown>,
	traits: { vocabulary: boolean; speakers: boolean }
): System {
	return {
		id,
		...traits,
		async transcribe(money, request) {
			await money.check('gateway', (request.seconds / 3600) * 1.2);
			const body = JSON.stringify({
				audio: readFileSync(request.file).toString('base64'),
				mediaType: 'audio/mpeg',
				providerOptions: options(request)
			});
			const started = Date.now();
			const response = await patiently(() =>
				fetch('https://ai-gateway.vercel.sh/v4/ai/transcription-model', {
					method: 'POST',
					headers: {
						Authorization: `Bearer ${requireEnv('AI_GATEWAY_API_KEY')}`,
						'ai-gateway-protocol-version': '0.0.1',
						'ai-transcription-model-specification-version': '4',
						'ai-model-id': model,
						'Content-Type': 'application/json'
					},
					body
				})
			);
			if (!response.ok) {
				throw new Error(`${id}: ${response.status} ${(await response.text()).slice(0, 300)}`);
			}
			const parsed = gatewayResponse.parse(await response.json());
			const ms = Date.now() - started;
			const usd = Number(parsed.providerMetadata.gateway.cost);
			money.record('gateway', `${id} ${path.basename(request.file)}`, usd);
			return { words: fromGateway(parsed), ms, usd, seconds: request.seconds };
		}
	};
}

const prediction = z.object({
	id: z.string(),
	status: z.string(),
	output: z.unknown(),
	error: z.unknown().optional(),
	metrics: optional(z.looseObject({ predict_time: optional(z.number()) })),
	urls: optional(z.object({ get: z.string() }))
});

const replicateHeaders = () => ({ Authorization: `Bearer ${requireEnv('REPLICATE_API_TOKEN')}` });

const uploads = new Map<string, Promise<string>>();

/** Replicate takes a URL: the file goes to its own files API once per run. */
function upload(file: string): Promise<string> {
	let url = uploads.get(file);
	if (url === undefined) {
		url = (async () => {
			const form = new FormData();
			form.set(
				'content',
				new Blob([readFileSync(file)], { type: 'audio/mpeg' }),
				path.basename(file)
			);
			const response = await patiently(() =>
				fetch('https://api.replicate.com/v1/files', {
					method: 'POST',
					headers: replicateHeaders(),
					body: form
				})
			);
			if (!response.ok) throw new Error(`upload ${response.status}: ${await response.text()}`);
			return z.object({ urls: z.object({ get: z.string() }) }).parse(await response.json()).urls
				.get;
		})();
		uploads.set(file, url);
	}
	return url;
}

let nextSlot = Promise.resolve();

/** Replicate creates six predictions a minute under 5 USD of credit: one every eleven seconds. */
function slot(): Promise<void> {
	const mine = nextSlot;
	nextSlot = mine.then(() => sleep(11_000));
	return mine;
}

async function predict(
	version: string,
	input: Record<string, unknown>
): Promise<z.infer<typeof prediction>> {
	await slot();
	const response = await patiently(() =>
		fetch('https://api.replicate.com/v1/predictions', {
			method: 'POST',
			headers: { ...replicateHeaders(), 'Content-Type': 'application/json' },
			body: JSON.stringify({ version, input })
		})
	);
	if (!response.ok) throw new Error(`replicate ${response.status}: ${await response.text()}`);
	let current = prediction.parse(await response.json());
	while (current.status === 'starting' || current.status === 'processing') {
		await sleep(3000);
		const poll = await patiently(() => fetch(current.urls!.get, { headers: replicateHeaders() }));
		current = prediction.parse(await poll.json());
	}
	if (current.status !== 'succeeded') {
		throw new Error(`replicate ${current.status}: ${JSON.stringify(current.error).slice(0, 300)}`);
	}
	return current;
}

/** Hardware list prices per second, replicate.com/pricing on 2027-01-01. */
const T4 = 0.000225;
const L40S = 0.000975;

function replicate(
	id: string,
	version: string,
	input: (url: string, request: Request) => Record<string, unknown>,
	read: (output: unknown) => Word[],
	price: { perSecondRunning: number } | { perMinuteOfAudio: number },
	traits: { vocabulary: boolean; speakers: boolean }
): System {
	return {
		id,
		...traits,
		async transcribe(money, request) {
			await money.check('replicate', 0.1);
			const url = await upload(request.file);
			const started = Date.now();
			const result = await predict(version, input(url, request));
			const ms = Date.now() - started;
			const usd =
				'perSecondRunning' in price
					? (result.metrics?.predict_time ?? ms / 1000) * price.perSecondRunning
					: (request.seconds / 60) * price.perMinuteOfAudio;
			money.record('replicate', `${id} ${path.basename(request.file)}`, usd);
			return { words: read(result.output), ms, usd, seconds: request.seconds };
		}
	};
}

const timedWords = z.object({
	text: optional(z.string()),
	words: optional(
		z.array(
			z.looseObject({
				text: z.string(),
				type: optional(z.string()),
				start: optional(z.number()),
				speaker_id: optional(z.string()),
				speaker: optional(z.string())
			})
		)
	),
	segments: optional(
		z.array(
			z.looseObject({
				text: z.string(),
				start: optional(z.number()),
				speaker: optional(z.union([z.string(), z.number()])),
				words: optional(z.array(z.looseObject({ word: z.string(), start: optional(z.number()) })))
			})
		)
	)
});

function fromSegments(output: unknown): Word[] {
	const parsed = timedWords.parse(output);
	if (parsed.words && parsed.words.length > 0) {
		return parsed.words
			.filter((word) => (word.type ?? 'word') === 'word')
			.map((word) => ({
				text: word.text,
				start: word.start ?? undefined,
				speaker: word.speaker_id ?? word.speaker ?? undefined
			}));
	}
	return (parsed.segments ?? []).flatMap((segment) => {
		const speaker = segment.speaker == null ? undefined : String(segment.speaker);
		if (segment.words && segment.words.length > 0) {
			return segment.words.map((word) => ({
				text: word.word.trim(),
				start: word.start ?? undefined,
				speaker
			}));
		}
		return wordsOf(segment.text, segment.start ?? undefined, speaker);
	});
}

const commaList = (vocabulary: readonly string[] | null) =>
	vocabulary === null ? undefined : vocabulary.join(', ');

export const SYSTEMS: readonly System[] = [
	gateway(
		'scribe-v3',
		'elevenlabs/scribe-v3',
		({ language }) => ({ elevenlabs: { languageCode: language, diarize: true } }),
		{ vocabulary: false, speakers: true }
	),
	replicate(
		'scribe-v2',
		'5cd433d181bb49b09d24d61c770861b169253acf02e58865a39200c81e727676',
		(url, { language, vocabulary }) => ({
			audio: url,
			language_code: language,
			diarize: true,
			keyterms: commaList(vocabulary)
		}),
		fromSegments,
		{ perMinuteOfAudio: 0.003667 },
		{ vocabulary: true, speakers: true }
	),
	gateway(
		'voxtral-small-3.1',
		'mistral/voxtral-small-transcribe-3.1',
		({ vocabulary }) => ({
			mistral: {
				diarize: true,
				timestampGranularities: ['segment'],
				...(vocabulary && { contextBias: vocabulary })
			}
		}),
		{ vocabulary: true, speakers: true }
	),
	gateway(
		'mai-2.5',
		'microsoft/mai-transcribe-2.5',
		({ vocabulary }) => ({
			azure: {
				diarization: { enabled: true },
				timestamps: 'word',
				...(vocabulary && { phraseList: { phrases: vocabulary } })
			}
		}),
		{ vocabulary: true, speakers: true }
	),
	replicate(
		'gemini-transcribe-1',
		'd2a1fba1930447bf303b37000f5a0ba69172b4a75b24498f23e2ab7c90779bf4',
		(url, { language, vocabulary }) => ({
			audio: url,
			mode: 'verbatim',
			language_codes: language === 'it' ? 'it-IT' : 'en-US',
			speaker_labels: true,
			word_timestamps: true,
			custom_vocabulary: commaList(vocabulary)
		}),
		fromSegments,
		{ perMinuteOfAudio: 0.0032 },
		{ vocabulary: true, speakers: true }
	),
	gateway(
		'deepgram-nova-3',
		'deepgram/nova-3',
		({ vocabulary }) => ({
			deepgram: {
				language: 'multi',
				diarize: true,
				punctuate: true,
				utterances: true,
				...(vocabulary && { keyterm: vocabulary })
			}
		}),
		{ vocabulary: true, speakers: true }
	),
	gateway(
		'gpt-transcribe',
		'openai/gpt-transcribe',
		({ language, vocabulary }) => ({
			openai: { languages: [language], ...(vocabulary && { keywords: vocabulary }) }
		}),
		{ vocabulary: true, speakers: false }
	),
	gateway(
		'assemblyai-3.7',
		'assemblyai/stt-3.7',
		({ language }) => ({ assemblyai: { languageCode: language } }),
		{ vocabulary: false, speakers: false }
	),
	replicate(
		'whisper-turbo+pyannote',
		'744c4f2bffae674f82e79ed46f9cc54796d4903b3e20e68353e05a93eb10a55c',
		(url, { language, vocabulary }) => ({
			file_url: url,
			language,
			prompt: commaList(vocabulary)
		}),
		fromSegments,
		{ perSecondRunning: L40S },
		{ vocabulary: true, speakers: true }
	),
	replicate(
		'whisper-large-v3',
		'8099696689d249cf8b122d833c36ac3f75505c666a395ca40ef26f68e7d3d16e',
		(url, { language, vocabulary }) => ({
			audio: url,
			language,
			initial_prompt: commaList(vocabulary)
		}),
		fromSegments,
		{ perSecondRunning: T4 },
		{ vocabulary: true, speakers: false }
	),
	replicate(
		'parakeet-tdt-v3',
		'74e605e7e05d1a7f52a5a7bb5d741a8b5a087309bee88ebdd249f63835f8a90d',
		(url) => ({ audio_file: url }),
		// The output is a JSON document in a string.
		(output) =>
			wordsOf(z.object({ text: z.string() }).parse(JSON.parse(z.string().parse(output))).text),
		{ perSecondRunning: L40S },
		{ vocabulary: false, speakers: false }
	)
];
