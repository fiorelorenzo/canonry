/**
 * Guardrail 5, resolved rather than accepted from a caller: which model a kept answer is
 * recorded as written by. Null on both when writing is switched off for the universe, which is
 * `runAsk`'s reading-only branch: the answer is the GM's own sentences quoted back, no model
 * call happened, and the record has to keep saying so.
 */
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import type { Db } from '@canonry/db';

export async function answeringModel(
	conn: Db,
	aiEnabled: boolean
): Promise<{ provider: string | null; modelId: string | null }> {
	if (aiEnabled) {
		try {
			const model = await resolveModel(conn, 'premium');
			return { provider: model.provider, modelId: model.modelId };
		} catch (err) {
			if (!(err instanceof ModelNotConfiguredError)) throw err;
		}
	}
	return { provider: null, modelId: null };
}
