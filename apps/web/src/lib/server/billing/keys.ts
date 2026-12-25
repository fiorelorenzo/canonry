/**
 * Server-side glue for /settings/keys (#90): wires @canonry/ai's byo-key.ts (encryption,
 * decryption) to this
 * app's own env access and db() singleton, so the route file stays a thin SvelteKit
 * load/actions shape - the same role #lib/server/media.ts plays for image generation.
 */
import { env } from '#lib/server/runtime-env.ts';
import {
	checkOwnKey,
	KNOWN_PROVIDERS,
	MissingGatewayEnvError,
	storeByoKey,
	textKeysPaused,
	type OwnKeyCheck
} from '@canonry/ai';
import { modelFactory } from '#lib/server/copilot.ts';
import { deleteByoKey, listByoKeys, setByoKeyActive, type ByoKeyRow } from '@canonry/db';
import { db } from '../db.js';

export type { ByoKeyRow };

/** Every provider a call of this product can go to on a user's key: the ones composition.ts
 * routes text through, then images and sound, which go to their providers directly. Not
 * `voyage`: embeddings and reranking are on Canonry's key whatever keys a GM saves. */
export const BYO_KEY_PROVIDERS: readonly string[] = [
	...KNOWN_PROVIDERS.filter((provider) => provider !== 'voyage'),
	'replicate',
	'elevenlabs'
];

export function isByoKeyProvider(value: string): boolean {
	return BYO_KEY_PROVIDERS.includes(value);
}

export async function listKeysForUser(userId: string): Promise<ByoKeyRow[]> {
	return listByoKeys(db(), userId);
}

/** Encrypts and stores `plaintext`, replacing and reactivating any existing key for the
 * same provider. The caller (the form action) is responsible for never doing anything
 * else with `plaintext` after this call returns. */
export async function addOrReplaceKey(
	userId: string,
	provider: string,
	plaintext: string
): Promise<ByoKeyRow> {
	return storeByoKey(db(), userId, provider, plaintext, env);
}

/** LOR-1695: the one small call that finds out whether a text key works. Null when there is
 * nothing to check. */
export async function checkKey(userId: string, provider: string): Promise<OwnKeyCheck | null> {
	try {
		return await checkOwnKey(db(), userId, provider, modelFactory);
	} catch (err) {
		if (err instanceof MissingGatewayEnvError) return 'failed';
		throw err;
	}
}

export async function refusalsPaused(userId: string): Promise<boolean> {
	return textKeysPaused(db(), userId);
}

export async function setKeyActive(
	userId: string,
	provider: string,
	active: boolean
): Promise<void> {
	await setByoKeyActive(db(), userId, provider, active);
}

export async function removeKey(userId: string, provider: string): Promise<void> {
	await deleteByoKey(db(), userId, provider);
}
