/**
 * LOR-1695: one tiny call that finds out whether a saved text key works, on save and when the GM
 * presses Test. Everything it teaches about the key is recorded as for any other call.
 */
import type { Db } from '@canonry/db';
import type { LanguageModel } from 'ai';
import { OwnKeyError, type OwnKeyReason } from './own-key-error.js';
import { failedSend, ownKeyCallOptions, servedBy } from './own-key.js';
import { reopenTextKey, settleTextKey, type TextKey } from './own-key-state.js';
import { ModelNotConfiguredError, resolveModel, type ResolvedModel } from './models.js';
import { isTextKeyProvider, ownTextKeysEnabled } from './text-keys.js';
import { computeCost, recordCall } from './usage.js';

export type OwnKeyCheck =
	| 'verified'
	| Extract<OwnKeyReason, 'rejected' | 'ours' | 'unconfirmed' | 'paused' | 'busy'>
	/** No job is routed to the key's provider, so there is nothing to call. */
	| 'unrouted'
	/** The call failed for a reason that says nothing about the key. */
	| 'failed';

const CHECK_LIMIT_MS = 30_000;

async function routedModel(db: Db, provider: string): Promise<ResolvedModel | null> {
	for (const purpose of ['cheap', 'premium', 'multimodal', 'import'] as const) {
		try {
			const model = await resolveModel(db, purpose);
			if (model.provider === provider) return model;
		} catch (err) {
			if (!(err instanceof ModelNotConfiguredError)) throw err;
		}
	}
	return null;
}

/** Null when there is nothing to check: text keys are off, or the key is not a text key's.
 * `modelFor` builds the client the call goes through (`createLanguageModel` in the app). */
export async function checkOwnKey(
	db: Db,
	userId: string,
	provider: string,
	modelFor: (model: ResolvedModel) => LanguageModel
): Promise<OwnKeyCheck | null> {
	if (!isTextKeyProvider(provider) || !ownTextKeysEnabled()) return null;
	const resolved = await routedModel(db, provider);
	if (!resolved) return 'unrouted';
	const model = modelFor(resolved);
	if (typeof model === 'string' || model.specificationVersion !== 'v4') {
		throw new Error(`checkOwnKey: no v4 client for ${provider}`);
	}

	const key = await reopenTextKey(db, userId, provider);
	if (key === null || key === 'busy' || key === 'paused') return key;
	// Whatever goes wrong below, the call's place is freed.
	try {
		return await sendCheck(db, userId, resolved, model, key);
	} finally {
		key.land();
	}
}

async function sendCheck(
	db: Db,
	userId: string,
	resolved: ResolvedModel,
	model: Extract<LanguageModel, { specificationVersion: 'v4' }>,
	key: TextKey
): Promise<OwnKeyCheck> {
	const { provider } = resolved;
	const sent = ownKeyCallOptions(
		{
			prompt: [{ role: 'user', content: [{ type: 'text', text: 'Reply with OK.' }] }],
			maxOutputTokens: 16
		},
		provider,
		key.apiKey,
		CHECK_LIMIT_MS
	);

	const startedAt = performance.now();
	let result;
	try {
		result = await model.doGenerate(sent);
	} catch (error) {
		const failure = await failedSend(db, userId, key, error, sent.abortSignal!);
		return failure instanceof OwnKeyError ? (failure.reason as OwnKeyCheck) : 'failed';
	}
	const usage = {
		inputTokens: result.usage.inputTokens.total ?? 0,
		outputTokens: result.usage.outputTokens.total ?? 0
	};
	await recordCall(db, {
		userId,
		universeId: null,
		agent: 'loremaster',
		operation: 'byo_key.check',
		provider: resolved.provider,
		modelId: resolved.modelId,
		...usage,
		embeddingTokens: 0,
		credits: 0,
		costEur: computeCost(resolved.params, {
			...usage,
			embeddingTokens: 0,
			images: 0
		}).costEur,
		latencyMs: Math.round(performance.now() - startedAt),
		requestId: null
	});
	const served = servedBy(result.providerMetadata);
	await settleTextKey(db, userId, key, served, usage);
	return served === 'own' ? 'verified' : served;
}
