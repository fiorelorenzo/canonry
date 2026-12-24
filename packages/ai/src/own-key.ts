/**
 * LOR-1695: a call made for a GM who has saved a key for its provider goes out on that key.
 *
 * `withQuota` and `withUsage` run a call as the account it is billed to (`runForAccount`), and
 * each transport takes that account's key for its own provider as it sends: the language models
 * `createLanguageModel` builds (`ownKeyModel`), Replicate and ElevenLabs (`takeOwnKey`). So a
 * path cannot charge a GM and send the call on Canonry's key by forgetting to pass one along.
 *
 * Text goes through the gateway, which retries a failed own key on Canonry's credentials and
 * says afterwards, in its routing report, whose key served the call. A text key is therefore
 * only used behind the operator's switch (`text-keys.ts`), and:
 *
 * - until one call is confirmed on it, one call at a time goes out and nothing of its answer is
 *   released before the report;
 * - an account never has more than a few calls out on its keys, so one that stops working gives
 *   away no more answers than those (LOR-1716);
 * - a call the report puts on our key, or that the provider refuses, stops the key until it is
 *   replaced or tested; a call that cannot be confirmed either way is not held against the key,
 *   which waits a while instead;
 * - a few such calls in a day stop the account's text keys (`own-key-state.ts`);
 * - a call is never aborted once sent, so each one reaches its report.
 *
 * The plaintext key exists only inside the one request. The AI SDK keeps the request body, key
 * included, on the errors it throws and the results it returns, so neither leaves this module.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from '@canonry/db';
import { APICallError, wrapLanguageModel, type LanguageModel } from 'ai';
import type { ModelCallAgent } from '@canonry/db/schema';
import { byokProviderOptions } from './gateway.js';
import { modelParams, type ResolvedModel } from './models.js';
import { OwnKeyError } from './own-key-error.js';
import {
	ownKeyState,
	refusedByProvider,
	releaseTextKey,
	settleTextKey,
	takeDirectKey,
	takeTextKey,
	type TextKey
} from './own-key-state.js';
import { chargeFor } from './prices.js';
import { isTextKeyProvider, ownTextKeysEnabled } from './text-keys.js';
import { computeCost, recordCall } from './usage.js';

export { OwnKeyError, type OwnKeyReason } from './own-key-error.js';

interface Account {
	db: Db;
	userId: string;
	/** Providers whose key of this account carried a call. */
	used: Set<string>;
	/** Providers a call of the run went out to on our credentials, with text keys on. */
	ours: Set<string>;
	/** Absent for a run that makes no text call. */
	calls?: AccountCalls | undefined;
}

/** What the calls of a run are recorded as, and what one that goes out on our credentials has to
 * pass first. */
export interface AccountCalls {
	universeId: string | null;
	agent: ModelCallAgent;
	operation: string;
	/** The model the run is priced by. */
	model?: ResolvedModel | undefined;
	/** Filled with the providers a text call went out to on our credentials: such a run is not
	 * free, whatever else it ran on. */
	ours?: Set<string> | undefined;
	/** LOR-1716: awaited before a text call that takes no key of the account's is sent; throwing
	 * stops it. */
	beforeOurs?: (() => Promise<void>) | undefined;
}

const running = new AsyncLocalStorage<Account>();

/** Runs `fn` with its model calls billed to `userId`. `used` collects the providers whose own
 * key carried one of them. A null user is the system: no key. */
export async function runForAccount<T>(
	db: Db,
	userId: string | null,
	used: Set<string>,
	fn: () => Promise<T>,
	calls?: AccountCalls
): Promise<T> {
	if (userId === null) return fn();
	const outer = running.getStore();
	// A run inside another of the same account is held to what that one is held to.
	const same = outer?.userId === userId ? outer : undefined;
	const held = same?.calls?.beforeOurs;
	const own = calls?.beforeOurs;
	const account: Account = {
		db,
		userId,
		used,
		ours: calls?.ours ?? new Set(),
		calls: calls
			? {
					...calls,
					beforeOurs: held
						? async () => {
								await held();
								await own?.();
							}
						: own
				}
			: same?.calls
	};
	try {
		return await running.run(account, fn);
	} finally {
		if (same) {
			for (const provider of used) same.used.add(provider);
			for (const provider of account.ours) same.ours.add(provider);
		}
	}
}

/** LOR-1716: what `operation` costs the run in progress, from what its calls have done rather
 * than from what the key looks like now: nothing only when one took the account's key for
 * `provider` and none went out on ours. A key saved or deleted part way changes neither. */
export async function priceOfRun(db: Db, operation: string, provider: string): Promise<number> {
	const account = running.getStore();
	if (account?.used.has(provider) && account.ours.size === 0) return 0;
	return (await chargeFor(db, operation)).credits;
}

/** An image or sound key, for the transport that is about to send with it. */
export interface OwnKey {
	apiKey: string;
	/** The call ran: a failure recorded on the key is over. */
	worked(): Promise<void>;
	/** The call failed: the error to throw, recorded on the key when `status` is about the key
	 * or its account, so a failure in the background is seen too. */
	failed(status: number): Promise<OwnKeyError>;
}

/** The key the running account saved for an image or sound `provider`, or null. Only a
 * transport calls this, at the moment it sends: taking the key is what makes the call free. */
export async function takeOwnKey(provider: string): Promise<OwnKey | null> {
	const account = running.getStore();
	if (!account) return null;
	const key = await takeDirectKey(account.db, account.userId, provider);
	if (key) account.used.add(provider);
	return key;
}

/** Whether a call of `userId` to `provider` would go out on their own key, without reading it.
 * Only then is it free: a key that is stopped or waiting is not. */
export async function hasOwnKey(db: Db, userId: string, provider: string): Promise<boolean> {
	const state = await ownKeyState(db, userId, provider);
	return state.status === 'verified' || state.status === 'unverified';
}

/** What `operation` costs `userId` when `provider` runs it: nothing on their own key. The number
 * a button shows and a record keeps. */
export async function priceForUser(
	db: Db,
	userId: string,
	operation: string,
	provider: string
): Promise<{ credits: number; ownKey: boolean }> {
	const ownKey = await hasOwnKey(db, userId, provider);
	return { credits: ownKey ? 0 : (await chargeFor(db, operation)).credits, ownKey };
}

type Model = Extract<LanguageModel, { specificationVersion: 'v4' }>;
type CallOptions = Parameters<Model['doGenerate']>[0];
type StreamPart =
	Awaited<ReturnType<Model['doStream']>>['stream'] extends ReadableStream<infer P> ? P : never;
type Usage = Extract<StreamPart, { type: 'finish' }>['usage'];
type Metadata = Awaited<ReturnType<Model['doGenerate']>>['providerMetadata'];

/** How long a sent call may take before it counts as unconfirmed. */
const CALL_LIMIT_MS = 4 * 60_000;

/** Whose key the gateway says served the call. No report, or one that names no credential, says
 * neither. */
export function servedBy(metadata: unknown): 'own' | 'ours' | 'unconfirmed' {
	const models = (
		metadata as {
			gateway?: {
				routing?: {
					modelAttempts?: {
						providerAttempts?: { success?: boolean; credentialType?: string }[];
					}[];
				};
			};
		} | null
	)?.gateway?.routing?.modelAttempts;
	const served = models?.flatMap((m) => m.providerAttempts ?? []).filter((a) => a.success) ?? [];
	if (served.some((a) => a.credentialType === 'system')) return 'ours';
	return served.length > 0 && served.every((a) => a.credentialType === 'byok')
		? 'own'
		: 'unconfirmed';
}

/** The options of one call sent with `key`: the request stays with that key's provider, and the
 * caller's abort is kept from it (see above). */
export function ownKeyCallOptions(
	params: CallOptions,
	provider: string,
	apiKey: string,
	limitMs = CALL_LIMIT_MS
): CallOptions {
	return {
		...params,
		abortSignal: AbortSignal.timeout(limitMs),
		providerOptions: {
			...params.providerOptions,
			gateway: {
				...params.providerOptions?.gateway,
				...byokProviderOptions(provider, apiKey).gateway,
				only: [provider]
			}
		}
	};
}

const tokens = (usage: Usage | undefined) => ({
	inputTokens: usage?.inputTokens.total ?? 0,
	outputTokens: usage?.outputTokens.total ?? 0
});

/** What a failed send means for the key and for the caller. A refusal of the key stops it;
 * anything else says nothing about it and keeps its HTTP status and whether it is worth
 * retrying, so the SDK still retries what it would have. */
export async function failedSend(
	db: Db,
	userId: string,
	key: TextKey,
	error: unknown,
	signal: AbortSignal
): Promise<unknown> {
	const { statusCode, isRetryable } = (error ?? {}) as {
		statusCode?: unknown;
		isRetryable?: unknown;
	};
	const status = typeof statusCode === 'number' ? statusCode : undefined;
	if (signal.aborted) return settleTextKey(db, userId, key, 'unconfirmed');
	if (status === 401 || status === 402 || status === 403) {
		return refusedByProvider(db, userId, key, status);
	}
	await releaseTextKey(db, key);
	return new APICallError({
		message: `The ${key.provider} call failed${status === undefined ? '' : ` (HTTP ${status})`}.`,
		url: 'own-key',
		requestBodyValues: {},
		...(status === undefined ? {} : { statusCode: status }),
		isRetryable: isRetryable === true
	});
}

/** `promise`, or the caller's abort reason if that comes first. The call runs on either way. */
function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (!signal) return promise;
	promise.catch(() => {});
	return new Promise<T>((resolve, reject) => {
		const abort = () => reject(signal.reason);
		if (signal.aborted) return abort();
		signal.addEventListener('abort', abort, { once: true });
		promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
	});
}

const confirmed = (metadata: Metadata): NonNullable<Metadata> => ({
	...metadata,
	canonry: { ownKey: true }
});

/** LOR-1716: the cost of a refused call whose reader had already gone, which nothing else will
 * record: it may have run on our account. */
async function recordLost(
	account: Account,
	provider: string,
	modelId: string,
	refused: OwnKeyError,
	latencyMs: number
): Promise<void> {
	const { usage } = refused;
	const { calls } = account;
	if (!calls || !usage || usage.inputTokens + usage.outputTokens === 0) return;
	const counts = { ...usage, embeddingTokens: 0, images: 0 };
	const priced = calls.model;
	const params =
		priced?.provider === provider && priced.modelId === modelId
			? priced.params
			: await modelParams(account.db, provider, modelId);
	await recordCall(account.db, {
		userId: account.userId,
		universeId: calls.universeId,
		agent: calls.agent,
		operation: calls.operation,
		provider,
		modelId,
		...usage,
		embeddingTokens: 0,
		credits: 0,
		costEur: computeCost(params, counts).costEur,
		latencyMs,
		requestId: null
	});
}

/** `model`, sending the running account's key for `provider` when it has one. */
export function ownKeyModel(model: Model, provider: string, modelId = model.modelId): Model {
	/** The key this call goes out on, or null to send it as it is. */
	const take = async (params: CallOptions) => {
		const account = running.getStore();
		if (!account) return null;
		const key = await takeTextKey(account.db, account.userId, provider, params.abortSignal);
		if (!key) {
			// With text keys off every call is ours, checked and priced before the run.
			if (ownTextKeysEnabled() && isTextKeyProvider(provider)) {
				await account.calls?.beforeOurs?.();
				account.ours.add(provider);
			}
			return null;
		}
		account.used.add(provider);
		const startedAt = performance.now();
		const lost = (refused: OwnKeyError) =>
			recordLost(
				account,
				provider,
				modelId,
				refused,
				Math.round(performance.now() - startedAt)
			).catch((error: unknown) => console.error('own key: a lost call was not recorded:', error));
		return { ...account, key, lost, sent: ownKeyCallOptions(params, provider, key.apiKey) };
	};

	return wrapLanguageModel({
		model,
		middleware: {
			specificationVersion: 'v4',
			wrapGenerate: async ({ doGenerate, params, model: inner }) => {
				const own = await take(params);
				if (!own) return doGenerate();
				const { db, userId, key, sent, lost } = own;
				const call = (async () => {
					let result;
					try {
						result = await inner.doGenerate(sent);
					} catch (error) {
						throw await failedSend(db, userId, key, error, sent.abortSignal!);
					}
					const served = servedBy(result.providerMetadata);
					const refused = await settleTextKey(db, userId, key, served, tokens(result.usage));
					if (refused) {
						if (params.abortSignal?.aborted) await lost(refused);
						throw refused;
					}
					const { request: _request, ...answer } = result;
					return { ...answer, providerMetadata: confirmed(result.providerMetadata) };
				})();
				return unlessAborted(call, params.abortSignal);
			},
			wrapStream: async ({ doStream, params, model: inner }) => {
				const own = await take(params);
				if (!own) return doStream();
				const { db, userId, key, sent, lost } = own;
				let result;
				try {
					result = await inner.doStream(sent);
				} catch (error) {
					throw await failedSend(db, userId, key, error, sent.abortSignal!);
				}
				const reader = result.stream.getReader();
				const caller = params.abortSignal;
				// Set once the consumer has stopped listening; the report is still read.
				let gone = false;
				let abort: (() => void) | undefined;
				const stream = new ReadableStream<StreamPart>({
					start(controller) {
						const send = (part: StreamPart) => {
							if (!gone) controller.enqueue(part);
						};
						abort = () => {
							if (gone) return;
							gone = true;
							controller.error(caller!.reason);
						};
						caller?.addEventListener('abort', abort, { once: true });
						if (caller?.aborted) abort();
						/** Everything read so far of a key not yet confirmed. */
						const held: StreamPart[] = [];
						const read = async () => {
							for (;;) {
								let next;
								try {
									next = await reader.read();
								} catch (error) {
									next = { done: false, value: { type: 'error', error } as StreamPart } as const;
								}
								if (next.done) {
									// Cut short before the report: unconfirmed.
									const error = await settleTextKey(db, userId, key, 'unconfirmed');
									send({ type: 'error', error });
									return;
								}
								const part = next.value;
								if (part.type === 'error') {
									const error = await failedSend(db, userId, key, part.error, sent.abortSignal!);
									send({ type: 'error', error });
									return;
								}
								if (part.type === 'finish') {
									const served = servedBy(part.providerMetadata);
									const usage = tokens(part.usage);
									const refused = await settleTextKey(db, userId, key, served, usage);
									if (refused) {
										if (gone) await lost(refused);
										return send({ type: 'error', error: refused });
									}
									held.forEach(send);
									send({ ...part, providerMetadata: confirmed(part.providerMetadata) });
									return;
								}
								if (key.verified) send(part);
								else held.push(part);
							}
						};
						void read()
							.then(() => {
								if (!gone) controller.close();
							})
							.catch((error: unknown) => {
								if (!gone) controller.error(error);
							})
							.finally(() => {
								key.land();
								gone = true;
								caller?.removeEventListener('abort', abort!);
								reader.cancel().catch(() => {});
							});
					},
					cancel() {
						gone = true;
					}
				});
				const { request: _request, stream: _stream, ...answer } = result;
				return { ...answer, stream };
			}
		}
	});
}
