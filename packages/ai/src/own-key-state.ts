/**
 * LOR-1695: what an account's key may still be used for, and what each call teaches about it.
 * `own-key.ts` says why a text key is gated this way.
 */
import {
	activeByoKeySecret,
	addByoKeyRefusal,
	claimByoKeyCheck,
	countByoKeyRefusals,
	holdByoKey,
	markByoKeyFailed,
	markByoKeyVerified,
	releaseByoKeyCheck,
	touchByoKeyUsage,
	type ByoKeySecret,
	type ByoKeyVersion,
	type Db
} from '@canonry/db';
import { decryptApiKey } from './byo-key.js';
import { OwnKeyError } from './own-key-error.js';
import type { OwnKey } from './own-key.js';
import { isTextKeyProvider, ownTextKeysEnabled } from './text-keys.js';

/** This many refused text calls of one account in the window stop its text keys. */
export const REFUSAL_BUDGET = 3;
const REFUSAL_WINDOW_MS = 24 * 60 * 60_000;
/** How long a key waits after a call nothing could confirm. */
const HOLD_MS = 15 * 60_000;
/** Longer than a sent call may take, so only a dead process leaves the slot to expire. */
const CHECK_LEASE_MS = 5 * 60_000;
/** How long a call waits for the one that is checking the key. */
const WAIT_MS = 60_000;
/** How long a call waits for a place among those out: longer than any of them may take. */
const QUEUE_MS = CHECK_LEASE_MS + WAIT_MS;
const WAIT_STEP_MS = 250;
/** LOR-1716: the calls an account may have out on its text keys and not yet reported. A key that
 * stops working is found by the first report, so no more answers than these run on our account. */
export const MAX_IN_FLIGHT = 3;

/** One call out. `alone` marks it as the check of an unconfirmed key, and says no when another is
 * out on that provider, however often the key was saved since. */
interface Flight {
	alone(): boolean;
	land(): void;
}

/** In memory: one web process makes every call. */
const flights = new Map<string, Set<{ provider: string; unconfirmed: boolean }>>();

/** A place for one call of `userId`, or null when the account has to wait for one. */
function takeOff(userId: string, provider: string): Flight | null {
	const out = flights.get(userId) ?? new Set();
	if (out.size >= MAX_IN_FLIGHT) return null;
	const flight = { provider, unconfirmed: false };
	out.add(flight);
	flights.set(userId, out);
	return {
		alone() {
			for (const other of out) {
				if (other !== flight && other.provider === provider && other.unconfirmed) return false;
			}
			flight.unconfirmed = true;
			return true;
		},
		land() {
			if (out.delete(flight) && out.size === 0) flights.delete(userId);
		}
	};
}

export type OwnKeyState =
	/** No key in use: the call runs on Canonry's credentials and is charged. */
	| { status: 'none' }
	| { status: 'verified' | 'unverified'; key: ByoKeySecret }
	/** A key is on and nothing is sent with it; the call is not charged either, it is refused. */
	| { status: 'quarantined' | 'held' | 'paused'; key: ByoKeySecret };

export async function textKeysPaused(db: Db, userId: string): Promise<boolean> {
	const since = new Date(Date.now() - REFUSAL_WINDOW_MS);
	return (await countByoKeyRefusals(db, userId, since)) >= REFUSAL_BUDGET;
}

export async function ownKeyState(db: Db, userId: string, provider: string): Promise<OwnKeyState> {
	const text = isTextKeyProvider(provider);
	if (text && !ownTextKeysEnabled()) return { status: 'none' };
	const key = await activeByoKeySecret(db, userId, provider);
	if (!key) return { status: 'none' };
	// Images and sound have no key to fall back to: a failure costs Canonry nothing.
	if (!text) return { status: 'verified', key };
	if (key.failedAt) return { status: 'quarantined', key };
	if (key.retryAfter && key.retryAfter > new Date()) return { status: 'held', key };
	if (await textKeysPaused(db, userId)) return { status: 'paused', key };
	return { status: key.verifiedAt ? 'verified' : 'unverified', key };
}

export interface TextKey extends ByoKeyVersion {
	provider: string;
	apiKey: string;
	verified: boolean;
	/** The call is over: its place is free. Whatever records what it showed does this. */
	land(): void;
}

async function decrypted(db: Db, provider: string, key: ByoKeySecret) {
	const apiKey = decryptApiKey(key.ciphertext);
	await touchByoKeyUsage(db, key.id);
	return {
		id: key.id,
		ciphertext: key.ciphertext,
		provider,
		apiKey,
		verified: key.verifiedAt !== null
	};
}

/** The key a text call is about to be sent with, null when it goes out as Canonry's, or an
 * `OwnKeyError` when the GM's key is on and nothing may be sent with it. An account has
 * `MAX_IN_FLIGHT` calls out at most and an unconfirmed key one; the others wait. */
export async function takeTextKey(
	db: Db,
	userId: string,
	provider: string,
	signal?: AbortSignal
): Promise<TextKey | null> {
	if ((await ownKeyState(db, userId, provider)).status === 'none') return null;
	const started = Date.now();
	for (;;) {
		signal?.throwIfAborted();
		const flight = takeOff(userId, provider);
		let limit = QUEUE_MS;
		if (flight) {
			let taken = false;
			try {
				// Read with the place held, so what the call that freed it recorded is seen.
				const state = await ownKeyState(db, userId, provider);
				if (state.status === 'none') return null;
				if (state.status !== 'verified' && state.status !== 'unverified') {
					throw new OwnKeyError(provider, state.status);
				}
				const free =
					state.status === 'verified' ||
					(flight.alone() &&
						(await claimByoKeyCheck(db, state.key, new Date(Date.now() + CHECK_LEASE_MS))));
				if (free) {
					const key = await decrypted(db, provider, state.key);
					taken = true;
					return { ...key, land: flight.land };
				}
				limit = WAIT_MS;
			} finally {
				if (!taken) flight.land();
			}
		}
		if (Date.now() - started > limit) throw new OwnKeyError(provider, 'busy');
		await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
	}
}

/** A key to test: what stopped it is cleared and its slot taken. Null without an active key;
 * a string says why it cannot be tested now. */
export async function reopenTextKey(
	db: Db,
	userId: string,
	provider: string
): Promise<TextKey | 'paused' | 'busy' | null> {
	const key = await activeByoKeySecret(db, userId, provider);
	if (!key) return null;
	if (await textKeysPaused(db, userId)) return 'paused';
	const flight = takeOff(userId, provider);
	if (!flight) return 'busy';
	let taken = false;
	try {
		const until = new Date(Date.now() + CHECK_LEASE_MS);
		if (!flight.alone() || !(await claimByoKeyCheck(db, key, until, { reopen: true }))) {
			return 'busy';
		}
		const reopened = await decrypted(db, provider, key);
		taken = true;
		return { ...reopened, verified: false, land: flight.land };
	} finally {
		if (!taken) flight.land();
	}
}

export async function releaseTextKey(db: Db, key: TextKey): Promise<void> {
	try {
		await releaseByoKeyCheck(db, key);
	} finally {
		key.land();
	}
}

/** Records what a sent call showed, and returns the error to give instead of its answer: null
 * only when the call ran on the GM's key. */
export async function settleTextKey(
	db: Db,
	userId: string,
	key: TextKey,
	served: 'own',
	usage?: OwnKeyError['usage']
): Promise<null>;
export async function settleTextKey(
	db: Db,
	userId: string,
	key: TextKey,
	served: 'ours' | 'unconfirmed',
	usage?: OwnKeyError['usage']
): Promise<OwnKeyError>;
export async function settleTextKey(
	db: Db,
	userId: string,
	key: TextKey,
	served: 'own' | 'ours' | 'unconfirmed',
	usage?: OwnKeyError['usage']
): Promise<OwnKeyError | null>;
export async function settleTextKey(
	db: Db,
	userId: string,
	key: TextKey,
	served: 'own' | 'ours' | 'unconfirmed',
	usage?: OwnKeyError['usage']
): Promise<OwnKeyError | null> {
	// Landed after the record is written, so a call waiting for the place reads it.
	try {
		if (served === 'own') {
			await markByoKeyVerified(db, key);
			return null;
		}
		// The refusal is counted before the slot is freed, so a waiting call sees it.
		await addByoKeyRefusal(db, userId, key.provider);
		if (served === 'ours') await markByoKeyFailed(db, key, null);
		else {
			await holdByoKey(db, key, new Date(Date.now() + HOLD_MS));
			// For the operator: a healthy gateway always says. `BYO_TEXT_KEYS` turns text keys off.
			console.error(
				JSON.stringify({ event: 'own_key_unconfirmed', provider: key.provider, userId })
			);
		}
		return new OwnKeyError(key.provider, served, null, usage);
	} finally {
		key.land();
	}
}

export async function refusedByProvider(
	db: Db,
	userId: string,
	key: TextKey,
	status: number
): Promise<OwnKeyError> {
	try {
		await addByoKeyRefusal(db, userId, key.provider);
		await markByoKeyFailed(db, key, status);
		return new OwnKeyError(key.provider, 'rejected', status);
	} finally {
		key.land();
	}
}

/** The statuses that say something about an image or sound key rather than the request. */
const KEY_STATUSES: ReadonlySet<number> = new Set([401, 402, 403, 429]);

export async function takeDirectKey(
	db: Db,
	userId: string,
	provider: string
): Promise<OwnKey | null> {
	const state = await ownKeyState(db, userId, provider);
	if (state.status === 'none') return null;
	const { apiKey } = await decrypted(db, provider, state.key);
	return {
		apiKey,
		worked: () => markByoKeyVerified(db, state.key),
		failed: async (status) => {
			if (KEY_STATUSES.has(status)) await markByoKeyFailed(db, state.key, status);
			return new OwnKeyError(provider, 'rejected', status);
		}
	};
}
