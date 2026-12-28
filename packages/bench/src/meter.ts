/**
 * The one place a run's cost, tokens and latency are read: the gateway request itself.
 *
 * Every suite calls the product's functions, and every model call those make leaves this process
 * as a request to the AI Gateway, whose answer says what it used and what it billed
 * (`providerMetadata.gateway.cost`). Reading it here sees a call the product forgot to record,
 * carries the cached tokens `model_call` has no column for, and attributes concurrent calls of
 * several purposes to the case that made them (an async context, not a time window).
 *
 * `model_call` is then the second witness: {@link reconcile} reports tokens the gateway served
 * that the product's own ledger does not account for.
 *
 * It is also where a budget holds (LOR-2088): before a request leaves, the most it can cost is
 * reserved, and it is refused once that would pass the limit. Calls in flight count at their
 * reservation until the bill arrives.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { modelCall } from '@canonry/db/schema';
import type { Db } from '@canonry/db';
import { z } from 'zod';
import type { Call, Finding } from './record.js';

export interface Collected<T> {
	calls: Call[];
	/** Calls the gateway answered without a cost, by model. */
	unpriced: string[];
	/** Requests not sent because the budget was reached: the result is not a measurement. */
	refused: number;
	/** Wall time, the time spent scoring left out. */
	latencyMs: number;
	result: { ok: true; value: T } | { ok: false; error: unknown };
}

interface Bucket {
	calls: Call[];
	unpriced: string[];
	refused: number;
	pending: Promise<void>[];
	scoringMs: number;
}

export type MeteredCall = Omit<Call, 'scoring' | 'uncachedCostUsd'>;

/** What the prompt cache took off one model's bill for these cached tokens, in USD. */
export type CacheSaving = (model: string, cachedTokens: number) => number;

/** The dearest rates of one model for a prompt of this many tokens, in USD per token. */
export type PriceOf = (
	model: string,
	inputTokens: number
) => { inputUsd: number; outputUsd: number; maxOutputTokens: number | null } | undefined;

export interface SpendCap {
	/** What the meter may bill in all. Asked before every request: other runs of the day move it.
	 * With `siblingsSettled`, what it would be if the reservations they hold came back, which is
	 * what a request may wait for. */
	limitUsd(siblingsSettled?: boolean): number;
	price: PriceOf;
	/** Runs a check and its reservation with no other process in between. */
	exclusive?<T>(fn: () => T): T;
	/** Records a reservation, for a ledger that survives a kill. The function returned swaps it
	 * for what was billed. */
	reserve?(usd: number): (billedUsd: number) => void;
	/** How long a request waits for what other runs hold. */
	siblingWaitMs?: number;
}

export interface Meter {
	/** Everything billed since the meter was made, scoring included. A call the gateway did not
	 * price counts at what was reserved for it. */
	readonly spentUsd: number;
	/** A request was refused: every later one is too. */
	readonly stopped: boolean;
	collect<T>(fn: () => Promise<T>): Promise<Collected<T>>;
	scoring<T>(fn: () => Promise<T>): Promise<T>;
	/** Adds one call to the collection in progress. The interceptor's own entry point. */
	add(call: MeteredCall): void;
	/** Digests of the system prompts seen, by purpose. */
	prompts(): Record<string, string[]>;
	/** Watches `globalThis.fetch` until the returned function is called. */
	install(): () => void;
}

export interface GatewayRequest {
	model: string;
	endpoint: 'language' | 'embedding' | 'reranking';
	/** Whether the prompt carries a file or an image, which tells `multimodal` from `cheap`. */
	hasFile: boolean;
}

export type PurposeOf = (request: GatewayRequest) => string;

/** Purpose from `model_config`'s active rows, as `slug -> purposes`. */
export function purposeFrom(active: ReadonlyArray<{ purpose: string; slug: string }>): PurposeOf {
	return ({ model, endpoint, hasFile }) => {
		if (endpoint === 'embedding') return 'embedding';
		if (endpoint === 'reranking') return 'rerank';
		const purposes = active.filter((row) => row.slug === model).map((row) => row.purpose);
		if (hasFile && purposes.includes('multimodal')) return 'multimodal';
		return purposes.find((p) => p !== 'multimodal') ?? purposes[0] ?? 'other';
	};
}

/** How many distinct prompts one purpose keeps: a prompt that quotes a world has many. */
const PROMPT_DIGESTS = 20;

/** The output assumed of a request that sets no limit of its own: above the longest answer any
 * recorded call gave. */
export const ASSUMED_OUTPUT_TOKENS = 16_384;
/** The reservation of a model no price list names. */
export const UNPRICED_CALL_USD = 0.05;
/** Longer than the slowest recorded call: what a killed run held never comes back. */
const SIBLING_WAIT_MS = 5 * 60_000;
const SIBLING_POLL_MS = 500;

/** The most one request is taken to cost. `dearest` is the most this run paid for the model. */
function worstCase(price: PriceOf, model: string, request: Request, dearest: number): number {
	const { inputTokens, maxOutputTokens, endpoint } = request;
	const rates = price(model, inputTokens);
	if (!rates) return Math.max(dearest, UNPRICED_CALL_USD);
	const input = inputTokens * rates.inputUsd;
	if (endpoint !== 'language') return input;
	if (maxOutputTokens !== undefined) return input + maxOutputTokens * rates.outputUsd;
	const assumed = Math.min(ASSUMED_OUTPUT_TOKENS, rates.maxOutputTokens ?? ASSUMED_OUTPUT_TOKENS);
	return Math.max(dearest, input + assumed * rates.outputUsd);
}

interface Request {
	endpoint: GatewayRequest['endpoint'];
	inputTokens: number;
	maxOutputTokens: number | undefined;
}

/** Answered in place of the gateway: a 402 is retried neither by the AI SDK nor by the product. */
const refusal = () =>
	new Response(
		JSON.stringify({
			error: { type: 'budget_exceeded', message: 'bench budget reached: request not sent' }
		}),
		{ status: 402, headers: { 'content-type': 'application/json' } }
	);

export function createMeter(
	purposeOf: PurposeOf,
	cacheSaving: CacheSaving = () => 0,
	cap?: SpendCap
): Meter {
	const context = new AsyncLocalStorage<{ bucket: Bucket; scoring: boolean }>();
	const prompts = new Map<string, Set<string>>();
	const dearest = new Map<string, number>();
	const waiting = new Set<() => void>();
	let spentUsd = 0;
	let inFlightUsd = 0;
	let stopped = false;

	function record(call: MeteredCall): void {
		const at = context.getStore();
		at?.bucket.calls.push({
			...call,
			uncachedCostUsd: call.costUsd + cacheSaving(call.model, call.cachedTokens),
			scoring: at.scoring
		});
	}

	function wake(): void {
		for (const resume of [...waiting]) resume();
	}

	/** Until a call of this run is billed, `signal` aborts, or `ms` pass. */
	const pause = (signal: AbortSignal | null | undefined, ms: number | undefined) =>
		new Promise<void>((resolve) => {
			const done = () => {
				clearTimeout(timer);
				waiting.delete(done);
				signal?.removeEventListener('abort', done);
				resolve();
			};
			const timer = ms === undefined ? undefined : setTimeout(done, ms);
			waiting.add(done);
			signal?.addEventListener('abort', done, { once: true });
		});

	/**
	 * Takes `usd` out of the budget, waiting when only reservations are in the way: this run's,
	 * until their bills, or another run's, for a while. Null once it cannot fit, which stops the
	 * run; so does a caller that gives up while it waits, whose case is as incomplete.
	 */
	async function reserve(
		usd: number,
		signal: AbortSignal | null | undefined
	): Promise<((billedUsd: number) => void) | null> {
		const exclusive = <T>(fn: () => T) => (cap!.exclusive ? cap!.exclusive(fn) : fn());
		let waited = false;
		let deadline: number | undefined;
		while (!stopped) {
			if (signal?.aborted) {
				if (!waited) signal.throwIfAborted();
				break;
			}
			let next: ((billedUsd: number) => void) | 'own' | 'siblings' | 'over';
			try {
				next = exclusive(() => {
					const limit = cap!.limitUsd() + 1e-9;
					if (spentUsd + usd > limit) {
						return spentUsd + usd <= cap!.limitUsd(true) + 1e-9 ? 'siblings' : 'over';
					}
					if (spentUsd + inFlightUsd + usd > limit) return 'own';
					const release = cap!.reserve?.(usd) ?? (() => {});
					inFlightUsd += usd;
					return release;
				});
			} catch {
				// A total that cannot be read or locked allows nothing.
				break;
			}
			if (typeof next === 'function') return next;
			if (next === 'over') break;
			let poll: number | undefined;
			if (next === 'siblings') {
				const wait = cap!.siblingWaitMs ?? SIBLING_WAIT_MS;
				deadline ??= performance.now() + wait;
				if (performance.now() >= deadline) break;
				poll = Math.min(SIBLING_POLL_MS, wait);
			}
			waited = true;
			await pause(signal, poll);
		}
		stopped = true;
		wake();
		return null;
	}

	function watch(original: typeof fetch): typeof fetch {
		return async (input, init) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
			const endpoint: GatewayRequest['endpoint'] | null = url.endsWith('/language-model')
				? 'language'
				: url.endsWith('/embedding-model')
					? 'embedding'
					: url.endsWith('/reranking-model')
						? 'reranking'
						: null;
			if (endpoint === null) return original(input, init);

			const headers = new Headers(init?.headers);
			const model = headers.get('ai-language-model-id') ?? headers.get('ai-model-id') ?? 'unknown';
			const { hasFile, system, inputTokens, maxOutputTokens } = readPrompt(init?.body);
			const at = context.getStore();
			let reserved = 0;
			let release: ((billedUsd: number) => void) | null = null;
			if (cap) {
				const request = { endpoint, inputTokens, maxOutputTokens };
				reserved = worstCase(cap.price, model, request, dearest.get(model) ?? 0);
				release = await reserve(reserved, init?.signal);
				if (!release) {
					if (at) at.bucket.refused++;
					// A caller that gave up is told so, not that it was refused.
					init?.signal?.throwIfAborted();
					return refusal();
				}
			}
			const purpose = purposeOf({ model, endpoint, hasFile });
			if (system !== null) {
				const seen = prompts.get(purpose) ?? new Set();
				if (seen.size < PROMPT_DIGESTS) seen.add(createHash('sha256').update(system).digest('hex'));
				prompts.set(purpose, seen);
			}

			const started = performance.now();
			const base = { purpose, model };
			const nothing = () => ({
				...base,
				inputTokens: 0,
				outputTokens: 0,
				cachedTokens: 0,
				reasoningTokens: 0,
				costUsd: 0,
				latencyMs: Math.round(performance.now() - started)
			});
			let response: Response;
			/** The reservation gives way to what was billed. */
			const settle = (billedUsd: number, call: MeteredCall) => {
				inFlightUsd -= reserved;
				spentUsd += billedUsd;
				try {
					release?.(billedUsd);
				} catch {
					// The reservation stays in the ledger, and nothing more is sent.
					stopped = true;
				}
				record(call);
				wake();
			};
			// A call with no answer, or one that cannot be read, may still have been billed.
			const lost = () => {
				at?.bucket.unpriced.push(model);
				settle(reserved, nothing());
			};
			try {
				response = await original(input, init);
			} catch (error) {
				lost();
				throw error;
			}
			// The reader of the answer takes `response`; this reads the other branch, so a stream
			// is not held back.
			const settled = response
				.clone()
				.text()
				.then((text) => {
					if (!response.ok) return settle(0, nothing());
					const answer = readAnswer(text);
					const { costUsd } = answer;
					if (costUsd === undefined) at?.bucket.unpriced.push(model);
					else dearest.set(model, Math.max(costUsd, dearest.get(model) ?? 0));
					settle(costUsd ?? reserved, { ...nothing(), ...answer, costUsd: costUsd ?? 0 });
				})
				.catch(lost);
			at?.bucket.pending.push(settled);
			return response;
		};
	}

	return {
		get spentUsd() {
			return spentUsd;
		},
		get stopped() {
			return stopped;
		},
		add(call) {
			spentUsd += call.costUsd;
			record(call);
		},
		async collect<T>(fn: () => Promise<T>): Promise<Collected<T>> {
			const bucket: Bucket = { calls: [], unpriced: [], refused: 0, pending: [], scoringMs: 0 };
			const started = performance.now();
			let result: Collected<T>['result'];
			try {
				result = { ok: true, value: await context.run({ bucket, scoring: false }, fn) };
			} catch (error) {
				result = { ok: false, error };
			}
			const latencyMs = Math.max(0, Math.round(performance.now() - started - bucket.scoringMs));
			await Promise.all(bucket.pending);
			const { calls, unpriced, refused } = bucket;
			return { calls, unpriced, refused, latencyMs, result };
		},
		async scoring<T>(fn: () => Promise<T>): Promise<T> {
			const at = context.getStore();
			if (!at) return fn();
			const started = performance.now();
			try {
				return await context.run({ bucket: at.bucket, scoring: true }, fn);
			} finally {
				at.bucket.scoringMs += performance.now() - started;
			}
		},
		prompts: () =>
			Object.fromEntries([...prompts].map(([purpose, seen]) => [purpose, [...seen].sort()])),
		install() {
			const original = globalThis.fetch;
			globalThis.fetch = watch(original);
			return () => {
				globalThis.fetch = original;
			};
		}
	};
}

const promptSchema = z.object({
	maxOutputTokens: z.number().optional(),
	prompt: z
		.array(
			z.object({
				role: z.string(),
				content: z.union([z.string(), z.array(z.looseObject({ type: z.string() }))])
			})
		)
		.optional()
});

/** A tool that answers with more than JSON, a page rendered as a picture among it. */
const contentResultSchema = z.object({
	type: z.literal('tool-result'),
	output: z.object({
		type: z.literal('content'),
		value: z.array(z.looseObject({ type: z.string() }))
	})
});

/** The files of one message part: itself, or the ones a tool result carries. */
function filesIn(part: { type: string }): object[] {
	if (part.type === 'file') return [part];
	const result = contentResultSchema.safeParse(part).data;
	return result ? result.output.value.filter((value) => value.type !== 'text') : [];
}

/**
 * The system prompt, whether a file rides along and how large the request can be, from a request
 * body. Text is taken at two characters a token, which no language it sends goes under; a file
 * is sent as base64, whose length says little, so it is taken at 2,000 tokens and one more per
 * twenty characters.
 */
function readPrompt(body: unknown): {
	hasFile: boolean;
	system: string | null;
	inputTokens: number;
	maxOutputTokens: number | undefined;
} {
	if (typeof body !== 'string') {
		return { hasFile: false, system: null, inputTokens: 0, maxOutputTokens: undefined };
	}
	const request = promptSchema.safeParse(JSON.parse(body)).data;
	const prompt = request?.prompt ?? [];
	const system = prompt
		.flatMap((m) => (m.role === 'system' && typeof m.content === 'string' ? [m.content] : []))
		.join('\n');
	const files = prompt.flatMap((m) =>
		typeof m.content === 'string' ? [] : m.content.flatMap(filesIn)
	);
	const fileChars = files.reduce((sum, part) => sum + JSON.stringify(part).length, 0);
	return {
		hasFile: files.length > 0,
		system: system === '' ? null : system,
		inputTokens: Math.ceil((body.length - fileChars) / 2 + files.length * 2000 + fileChars / 20),
		maxOutputTokens: request?.maxOutputTokens
	};
}

const answerSchema = z.object({
	type: z.string().optional(),
	usage: z
		.object({
			inputTokens: z
				.object({ total: z.number().optional(), cacheRead: z.number().optional() })
				.optional(),
			outputTokens: z
				.object({ total: z.number().optional(), reasoning: z.number().optional() })
				.optional(),
			/** An embedding's usage. */
			tokens: z.number().optional()
		})
		.optional(),
	providerMetadata: z
		.object({
			gateway: z.object({ cost: z.union([z.string(), z.number()]).optional() }).optional()
		})
		.optional()
});
type Answer = z.infer<typeof answerSchema>;

export interface Usage {
	inputTokens: number;
	outputTokens: number;
	cachedTokens: number;
	reasoningTokens: number;
	/** Undefined when the gateway did not say. */
	costUsd: number | undefined;
}

/** Usage and cost from a JSON answer, or from the `finish` part of a stream. */
export function readAnswer(text: string): Usage {
	let answer: Answer = {};
	if (text.startsWith('data:')) {
		for (const line of text.split('\n')) {
			if (!line.startsWith('data:') || !line.includes('"finish"')) continue;
			const part = answerSchema.parse(JSON.parse(line.slice(5)));
			if (part.type === 'finish') answer = part;
		}
	} else {
		answer = answerSchema.parse(JSON.parse(text));
	}
	const usage = answer.usage;
	const cost = answer.providerMetadata?.gateway?.cost;
	return {
		inputTokens: usage?.inputTokens?.total ?? usage?.tokens ?? 0,
		outputTokens: usage?.outputTokens?.total ?? 0,
		cachedTokens: usage?.inputTokens?.cacheRead ?? 0,
		reasoningTokens: usage?.outputTokens?.reasoning ?? 0,
		costUsd: cost === undefined ? undefined : Number(cost)
	};
}

export interface LedgerRow {
	/** `provider/model`. */
	model: string;
	tokens: number;
}

/** What `model_call` gained since the last read. */
export type Ledger = () => Promise<LedgerRow[]>;

/** Reads the rows of `model_call` not read before. */
export function dbLedger(db: Db): Ledger {
	const seen = new Set<string>();
	return async () => {
		const rows = await db
			.select({
				id: modelCall.id,
				provider: modelCall.provider,
				modelId: modelCall.modelId,
				inputTokens: modelCall.inputTokens,
				outputTokens: modelCall.outputTokens,
				embeddingTokens: modelCall.embeddingTokens
			})
			.from(modelCall);
		const fresh = rows.filter((row) => !seen.has(row.id));
		for (const row of fresh) seen.add(row.id);
		return fresh.map((row) => ({
			model: row.modelId.includes('/') ? row.modelId : `${row.provider}/${row.modelId}`,
			tokens: row.inputTokens + row.outputTokens + row.embeddingTokens
		}));
	};
}

/** Models for which the gateway served more tokens than the product recorded. A judge's calls
 * are the bench's own and are expected to be nowhere. */
export function reconcile(
	calls: readonly Call[],
	rows: readonly LedgerRow[],
	where: { suite: string; caseId: string | null }
): Finding[] {
	const served = new Map<string, number>();
	for (const call of calls) {
		if (call.scoring) continue;
		served.set(call.model, (served.get(call.model) ?? 0) + call.inputTokens + call.outputTokens);
	}
	const findings: Finding[] = [];
	for (const [model, gatewayTokens] of served) {
		const recordedTokens = rows
			.filter((row) => row.model === model)
			.reduce((sum, row) => sum + row.tokens, 0);
		if (gatewayTokens > recordedTokens) {
			findings.push({ kind: 'unrecorded', ...where, model, gatewayTokens, recordedTokens });
		}
	}
	return findings;
}
