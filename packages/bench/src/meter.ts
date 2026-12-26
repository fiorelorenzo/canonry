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
	/** Wall time, the time spent scoring left out. */
	latencyMs: number;
	result: { ok: true; value: T } | { ok: false; error: unknown };
}

interface Bucket {
	calls: Call[];
	unpriced: string[];
	pending: Promise<void>[];
	scoringMs: number;
}

export type MeteredCall = Omit<Call, 'scoring' | 'uncachedCostUsd'>;

/** What the prompt cache took off one model's bill for these cached tokens, in USD. */
export type CacheSaving = (model: string, cachedTokens: number) => number;

export interface Meter {
	/** Everything billed since the meter was made, scoring included. */
	readonly spentUsd: number;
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

export function createMeter(purposeOf: PurposeOf, cacheSaving: CacheSaving = () => 0): Meter {
	const context = new AsyncLocalStorage<{ bucket: Bucket; scoring: boolean }>();
	const prompts = new Map<string, Set<string>>();
	let spentUsd = 0;

	function add(call: MeteredCall): void {
		spentUsd += call.costUsd;
		const at = context.getStore();
		at?.bucket.calls.push({
			...call,
			uncachedCostUsd: call.costUsd + cacheSaving(call.model, call.cachedTokens),
			scoring: at.scoring
		});
	}

	function watch(original: typeof fetch): typeof fetch {
		return async (input, init) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
			const endpoint = url.endsWith('/language-model')
				? 'language'
				: url.endsWith('/embedding-model')
					? 'embedding'
					: url.endsWith('/reranking-model')
						? 'reranking'
						: null;
			if (endpoint === null) return original(input, init);

			const headers = new Headers(init?.headers);
			const model = headers.get('ai-language-model-id') ?? headers.get('ai-model-id') ?? 'unknown';
			const { hasFile, system } = readPrompt(init?.body);
			const purpose = purposeOf({ model, endpoint, hasFile });
			if (system !== null) {
				const seen = prompts.get(purpose) ?? new Set();
				if (seen.size < PROMPT_DIGESTS) seen.add(createHash('sha256').update(system).digest('hex'));
				prompts.set(purpose, seen);
			}

			const at = context.getStore();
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
			// A call with no answer, or one that cannot be read, may still have been billed.
			const lost = () => {
				at?.bucket.unpriced.push(model);
				add(nothing());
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
					if (!response.ok) return add(nothing());
					const answer = readAnswer(text);
					if (answer.costUsd === undefined) at?.bucket.unpriced.push(model);
					add({ ...nothing(), ...answer, costUsd: answer.costUsd ?? 0 });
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
		add,
		async collect<T>(fn: () => Promise<T>): Promise<Collected<T>> {
			const bucket: Bucket = { calls: [], unpriced: [], pending: [], scoringMs: 0 };
			const started = performance.now();
			let result: Collected<T>['result'];
			try {
				result = { ok: true, value: await context.run({ bucket, scoring: false }, fn) };
			} catch (error) {
				result = { ok: false, error };
			}
			const latencyMs = Math.max(0, Math.round(performance.now() - started - bucket.scoringMs));
			await Promise.all(bucket.pending);
			return { calls: bucket.calls, unpriced: bucket.unpriced, latencyMs, result };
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
	prompt: z
		.array(
			z.object({
				role: z.string(),
				content: z.union([z.string(), z.array(z.object({ type: z.string() }))])
			})
		)
		.optional()
});

/** The system prompt and whether a file rides along, from a language model request body. */
function readPrompt(body: unknown): { hasFile: boolean; system: string | null } {
	if (typeof body !== 'string') return { hasFile: false, system: null };
	const prompt = promptSchema.safeParse(JSON.parse(body)).data?.prompt ?? [];
	const system = prompt
		.flatMap((m) => (m.role === 'system' && typeof m.content === 'string' ? [m.content] : []))
		.join('\n');
	const hasFile = prompt.some(
		(m) => typeof m.content !== 'string' && m.content.some((part) => part.type === 'file')
	);
	return { hasFile, system: system === '' ? null : system };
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
