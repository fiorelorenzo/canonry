/**
 * One picture from one arm, with what it was billed. Nothing is retried on its own: a retry
 * is a second bill, and a run that is started again asks for what is missing.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { generateImage, generateText } from 'ai';
import { z } from 'zod';
import { createGateway } from '@canonry/ai';
import { requireEnv } from '../../env.js';
import type { Arm, ReplicateArm } from './arms.js';
import type { Aspect } from './cases.js';
import { checkGatewayFloor, SpendStop, type Provider, type StudyLedger } from './ledger.js';

export interface Ask {
	prompt: string;
	/** Input pictures, JPEG. */
	images: readonly Buffer[];
	aspect: Aspect;
}

export interface Picture {
	bytes: Uint8Array;
	mediaType: string;
	costUsd: number;
	seconds: number;
	/** Warnings the provider sent: a setting it ignored is read here. */
	notes: string[];
}

export function providerOf(arm: Arm): Provider {
	return arm.api === 'replicate' ? 'replicate' : 'gateway';
}

/** The most a call is taken to cost before its bill: token-billed models get twice the list. */
export function reservation(arm: Arm, inputs: number): number {
	const listed = arm.usd + arm.usdPerInput * inputs;
	return arm.api === 'replicate' ? listed : listed * 2;
}

const creditsSchema = z.object({ balance: z.coerce.number() });

export async function gatewayBalance(): Promise<number> {
	const response = await fetch('https://ai-gateway.vercel.sh/v1/credits', {
		headers: { authorization: `Bearer ${requireEnv('AI_GATEWAY_API_KEY')}` }
	});
	if (!response.ok) throw new Error(`the gateway's balance answered ${response.status}`);
	return creditsSchema.parse(await response.json()).balance;
}

const costSchema = z.object({ gateway: z.object({ cost: z.coerce.number() }) });

/** The price the gateway states for one call, from its `providerMetadata`. */
export function gatewayCost(metadata: unknown): number | undefined {
	return costSchema.safeParse(metadata).data?.gateway.cost;
}

async function fromGateway(arm: Arm, ask: Ask): Promise<Omit<Picture, 'seconds'>> {
	requireEnv('AI_GATEWAY_API_KEY');
	const training = arm.noTraining ? { gateway: { disallowPromptTraining: true } } : {};
	if (arm.api === 'gateway-language') {
		const result = await generateText({
			model: createGateway().languageModel(arm.slug),
			maxRetries: 0,
			messages: [
				{
					role: 'user',
					content: [
						{ type: 'text', text: ask.prompt },
						...ask.images.map((data) => ({
							type: 'file' as const,
							data,
							mediaType: 'image/jpeg'
						}))
					]
				}
			],
			providerOptions: {
				...training,
				google: {
					responseModalities: ['IMAGE'],
					imageConfig: { aspectRatio: ask.aspect, imageSize: '1K' },
					thinkingConfig: { thinkingLevel: 'minimal' }
				}
			}
		});
		const file = result.files.find((f) => f.mediaType.startsWith('image/'));
		const costUsd = gatewayCost(result.providerMetadata);
		if (!file) {
			throw new BilledError(
				`no picture came back (${result.finishReason}): ${result.text.slice(0, 200)}`,
				costUsd
			);
		}
		return {
			bytes: file.uint8Array,
			mediaType: file.mediaType,
			costUsd: costUsd ?? reservation(arm, ask.images.length),
			notes: costUsd === undefined ? ['the gateway stated no cost'] : []
		};
	}
	if (arm.api !== 'gateway-image') throw new Error(`${arm.id} is not a gateway arm`);
	const args = arm.args(ask.aspect);
	const result = await generateImage({
		model: createGateway().imageModel(arm.slug),
		prompt: ask.images.length > 0 ? { text: ask.prompt, images: [...ask.images] } : ask.prompt,
		maxRetries: 0,
		...args,
		providerOptions: { ...training, ...args.providerOptions }
	});
	const costUsd = gatewayCost(result.providerMetadata);
	return {
		bytes: result.image.uint8Array,
		mediaType: result.image.mediaType,
		costUsd: costUsd ?? reservation(arm, ask.images.length),
		notes: [
			...result.warnings.map((w) => JSON.stringify(w)),
			...(costUsd === undefined ? ['the gateway stated no cost'] : [])
		]
	};
}

/** A call that was billed and gave no picture. */
export class BilledError extends Error {
	constructor(
		message: string,
		public readonly costUsd: number | undefined
	) {
		super(message);
		this.name = 'BilledError';
	}
}

const REPLICATE = 'https://api.replicate.com/v1';
/** The account creates six predictions a minute, production's included. */
const REPLICATE_SPACING_MS = 11_000;
const REPLICATE_POLL_BUDGET_MS = 5 * 60_000;
let lastSubmission = 0;

const predictionSchema = z.object({
	id: z.string(),
	status: z.string(),
	output: z.unknown().optional(),
	error: z.unknown().optional(),
	urls: z.object({ get: z.string().optional() }).optional()
});

type Prediction = z.infer<typeof predictionSchema>;

async function submit(arm: ReplicateArm & Arm, ask: Ask, token: string): Promise<Prediction> {
	const images = ask.images.map((data) => `data:image/jpeg;base64,${data.toString('base64')}`);
	for (let attempt = 1; ; attempt++) {
		const wait = lastSubmission + REPLICATE_SPACING_MS - Date.now();
		if (wait > 0) await sleep(wait);
		lastSubmission = Date.now();
		const response = await fetch(`${REPLICATE}/models/${arm.slug}/predictions`, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${token}`,
				'content-type': 'application/json',
				prefer: 'wait=60'
			},
			body: JSON.stringify({ input: arm.input(ask.prompt, images, ask.aspect) })
		});
		if (response.ok) return predictionSchema.parse(await response.json());
		const body = await response.text();
		if (response.status === 402 || /insufficient credit/i.test(body)) {
			throw new SpendStop('replicate', `Replicate says the credit is not enough: ${body}`);
		}
		if (response.status !== 429 || attempt === 3) {
			throw new Error(`Replicate answered ${response.status}: ${body.slice(0, 300)}`);
		}
		// Somebody else is using the limit, production most likely: stand well back.
		console.warn(`Replicate throttled ${arm.id}, waiting a minute`);
		await sleep(60_000);
	}
}

async function fromReplicate(arm: ReplicateArm & Arm, ask: Ask): Promise<Omit<Picture, 'seconds'>> {
	const token = requireEnv('REPLICATE_API_TOKEN');
	const headers = { authorization: `Bearer ${token}` };
	let prediction = await submit(arm, ask, token);
	const deadline = Date.now() + REPLICATE_POLL_BUDGET_MS;
	while (prediction.status === 'starting' || prediction.status === 'processing') {
		if (Date.now() > deadline) {
			throw new BilledError(`prediction ${prediction.id} never ended`, undefined);
		}
		await sleep(2_000);
		const url = prediction.urls?.get ?? `${REPLICATE}/predictions/${prediction.id}`;
		prediction = predictionSchema.parse(await (await fetch(url, { headers })).json());
	}
	if (prediction.status !== 'succeeded') {
		// Replicate bills per output picture, and there is none.
		throw new BilledError(
			`prediction ${prediction.id} ${prediction.status}: ${prediction.error}`,
			0
		);
	}
	const url = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
	if (typeof url !== 'string')
		throw new BilledError(`prediction ${prediction.id} has no output`, undefined);
	const file = await fetch(url, { headers });
	if (!file.ok) throw new BilledError(`the output answered ${file.status}`, undefined);
	return {
		bytes: new Uint8Array(await file.arrayBuffer()),
		mediaType: file.headers.get('content-type') ?? 'image/jpeg',
		// Replicate's API states no price: this is the page's, per picture made.
		costUsd: arm.usd + arm.usdPerInput * ask.images.length,
		notes: [`prediction ${prediction.id}`]
	};
}

export interface Money {
	study: StudyLedger;
	/** The machine's day total of `spend.ts`, which this study joins. */
	day: { reserve(usd: number): (billedUsd: number) => void };
}

/** Reserves, asks and settles. Every paid picture of the study goes through here. */
export async function draw(money: Money, arm: Arm, ask: Ask, label: string): Promise<Picture> {
	const most = reservation(arm, ask.images.length);
	const provider = providerOf(arm);
	if (provider === 'gateway') checkGatewayFloor(await gatewayBalance(), most);
	const settle = money.study.reserve(provider, most, label);
	const settleDay = money.day.reserve(most);
	const billed = (usd: number) => {
		settle(usd);
		settleDay(usd);
	};
	const started = performance.now();
	try {
		const picture =
			arm.api === 'replicate' ? await fromReplicate(arm, ask) : await fromGateway(arm, ask);
		billed(picture.costUsd);
		return { ...picture, seconds: (performance.now() - started) / 1000 };
	} catch (error) {
		// A refusal before anything ran is free; a failure that may have billed stays reserved.
		if (error instanceof SpendStop) billed(0);
		else if (error instanceof BilledError && error.costUsd !== undefined) billed(error.costUsd);
		else if (isRefused(error)) billed(0);
		throw error;
	}
}

/** The request was turned away before a model ran it. */
function isRefused(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	if ('statusCode' in error && typeof error.statusCode === 'number') {
		return error.statusCode >= 400 && error.statusCode < 500;
	}
	return error.message.startsWith('Replicate answered 4');
}
