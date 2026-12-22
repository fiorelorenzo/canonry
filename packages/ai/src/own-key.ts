/**
 * LOR-1695: a call made for a GM who has saved a key for its provider goes out on that key.
 *
 * `withQuota` and `withUsage` run a call as the account it is billed to (`runForAccount`), and
 * each transport takes that account's key for its own provider as it sends (`takeOwnKey`): the
 * language models `createLanguageModel` builds, Replicate and ElevenLabs. So a path cannot charge
 * a GM and send the call on Canonry's key by forgetting to pass one along.
 *
 * The plaintext key exists only inside the one request. The AI SDK keeps the request body, key
 * included, on the errors it throws and the results it returns, so neither leaves this module:
 * a failure becomes an `OwnKeyError`, which names the provider and the HTTP status and carries
 * nothing of the original.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { activeByoKeySecret, clearByoKeyFailure, markByoKeyFailed, type Db } from '@canonry/db';
import { wrapLanguageModel, type LanguageModel } from 'ai';
import { resolveByoKey } from './byo-key.js';
import { byokProviderOptions } from './gateway.js';
import { chargeFor } from './prices.js';

/** A call on the GM's own key failed, or was served on ours instead. The GM is not charged. */
export class OwnKeyError extends Error {
	constructor(
		readonly provider: string,
		/** The HTTP status, or null when the call was served on another credential. */
		readonly status: number | null
	) {
		super(
			status === null
				? `Your ${provider} key was not used: check it in your model keys. Nothing was charged to you.`
				: `A call with your ${provider} key failed (HTTP ${status}). Nothing was charged to you.`
		);
		this.name = 'OwnKeyError';
	}
}

interface Account {
	db: Db;
	userId: string;
	/** Providers whose key of this account carried a call. */
	used: Set<string>;
}

const running = new AsyncLocalStorage<Account>();

/** Runs `fn` with its model calls billed to `userId`. `used` collects the providers whose own
 * key carried one of them. A null user is the system: no key. */
export async function runForAccount<T>(
	db: Db,
	userId: string | null,
	used: Set<string>,
	fn: () => Promise<T>
): Promise<T> {
	if (userId === null) return fn();
	const outer = running.getStore();
	try {
		return await running.run({ db, userId, used }, fn);
	} finally {
		if (outer && outer.userId === userId) for (const provider of used) outer.used.add(provider);
	}
}

/** The key the running account saved for `provider`, decrypted, or null. Only a transport calls
 * this, at the moment it sends: taking the key is what makes the call free. */
export async function takeOwnKey(provider: string): Promise<string | null> {
	const account = running.getStore();
	if (!account) return null;
	const key = await resolveByoKey(account.db, account.userId, provider);
	if (!key) return null;
	account.used.add(provider);
	return key.apiKey;
}

/** The statuses that say something about the key or its account rather than the request. */
const KEY_STATUSES = new Set<number | null>([null, 401, 402, 403, 429]);

/** A call on the running account's key failed: the error to throw, recorded on the key when it
 * is about the key, so a failure in the background is seen too. */
export async function refuseOwnKey(provider: string, status: number | null): Promise<OwnKeyError> {
	const account = running.getStore();
	if (account && KEY_STATUSES.has(status)) {
		await markByoKeyFailed(account.db, account.userId, provider, status);
	}
	return new OwnKeyError(provider, status);
}

/** The running account's key served a call: a failure recorded on it is over. */
export async function ownKeyWorked(provider: string): Promise<void> {
	const account = running.getStore();
	if (account) await clearByoKeyFailure(account.db, account.userId, provider);
}

/** Whether `userId` has a key in use for `provider`, without reading it. */
export async function hasOwnKey(db: Db, userId: string, provider: string): Promise<boolean> {
	return (await activeByoKeySecret(db, userId, provider)) !== null;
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

/** What a failed own-key call is turned into: an abort stays an abort, anything else keeps its
 * HTTP status and nothing more. */
async function failure(provider: string, error: unknown, signal?: AbortSignal): Promise<unknown> {
	if (signal?.aborted) return signal.reason;
	const status = (error as { statusCode?: unknown } | null)?.statusCode;
	return refuseOwnKey(provider, typeof status === 'number' ? status : 500);
}

/** Whether every successful attempt the gateway reports ran on the caller's own credential. The
 * gateway retries a failed own key on ours unless the team turned that off, so an answer is not
 * proof the key worked. No report is not proof either. */
function servedByOwnKey(metadata: unknown): boolean {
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
	return served.length > 0 && served.every((a) => a.credentialType === 'byok');
}

/** `model`, sending the running account's key for `provider` when it has one. */
export function ownKeyModel(
	model: Extract<LanguageModel, { specificationVersion: 'v4' }>,
	provider: string
): Extract<LanguageModel, { specificationVersion: 'v4' }> {
	const sent = (params: { providerOptions?: Record<string, unknown> }) =>
		(params.providerOptions?.gateway as { byok?: unknown } | undefined)?.byok !== undefined;

	return wrapLanguageModel({
		model,
		middleware: {
			specificationVersion: 'v4',
			transformParams: async ({ params }) => {
				const apiKey = await takeOwnKey(provider);
				if (apiKey === null) return params;
				return {
					...params,
					providerOptions: {
						...params.providerOptions,
						gateway: {
							...params.providerOptions?.gateway,
							...byokProviderOptions(provider, apiKey).gateway,
							// The request stays with the provider whose key it carries.
							only: [provider]
						}
					}
				};
			},
			wrapGenerate: async ({ doGenerate, params }) => {
				if (!sent(params)) return doGenerate();
				let result;
				try {
					result = await doGenerate();
				} catch (error) {
					throw await failure(provider, error, params.abortSignal);
				}
				if (!servedByOwnKey(result.providerMetadata)) throw await refuseOwnKey(provider, null);
				await ownKeyWorked(provider);
				const { request: _request, ...answer } = result;
				return answer;
			},
			wrapStream: async ({ doStream, params }) => {
				if (!sent(params)) return doStream();
				let result;
				try {
					result = await doStream();
				} catch (error) {
					throw await failure(provider, error, params.abortSignal);
				}
				// The stream is read wherever its consumer is; what it reports belongs to this call.
				const account = running.getStore()!;
				const reader = result.stream.getReader();
				type Part = Awaited<ReturnType<typeof reader.read>>['value'] & {};
				const report = (part: Part, controller: ReadableStreamDefaultController<Part>) =>
					running.run(account, async () => {
						if (part.type === 'error') {
							const error = await failure(provider, part.error, params.abortSignal);
							controller.enqueue({ type: 'error', error });
						} else if (part.type === 'finish' && !servedByOwnKey(part.providerMetadata)) {
							controller.enqueue({ type: 'error', error: await refuseOwnKey(provider, null) });
						} else {
							if (part.type === 'finish') await ownKeyWorked(provider);
							controller.enqueue(part);
						}
					});
				const stream = new ReadableStream<Part>({
					async pull(controller) {
						let next;
						try {
							next = await reader.read();
						} catch (error) {
							controller.error(
								await running.run(account, () => failure(provider, error, params.abortSignal))
							);
							return;
						}
						if (next.done) return controller.close();
						await report(next.value, controller);
					},
					cancel: (reason) => reader.cancel(reason)
				});
				const { request: _request, stream: _stream, ...answer } = result;
				return { ...answer, stream };
			}
		}
	});
}
