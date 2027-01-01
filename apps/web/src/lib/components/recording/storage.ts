/**
 * LOR-2284: the line of `outbox.ts` and the open recording, in IndexedDB: one database for each
 * account, so that nobody's sound is ever another's to send. The sound and what the GM typed are
 * sealed with a key this browser makes and cannot read out, and each piece is gone once the server
 * has it. Signing out deletes the database, its key with it.
 */
import {
	cutAway,
	trimmed,
	type Cut,
	type Forgone,
	type Item,
	type OutboxStore,
	type Queued,
	type Waiting
} from './outbox.ts';

/** What a reload or a crash needs to go on with a recording. */
export interface Session {
	recordingId: string;
	world: string;
	sessionEntityId: string | null;
	/** This browser's clock when the server started the recording. */
	startedAt: number;
	mode: 'room' | 'call';
	deviceId: string | null;
	/** Who holds the recording on the server: this device, since it last took it. */
	holder: string;
	/** Chunks captured per "track/segment": what the end says the server should have. */
	captured: Record<string, number>;
	/** The next segment number of each track. */
	segments: Record<string, number>;
	/** The first piece per "track/segment" that an answer, a pause or another device left unsent. */
	forgone?: Record<string, number>;
	/** The last moment sound was captured, from the start of the recording. */
	aliveMs: number;
	paused: boolean;
	/** The GM has ended it: only sending is left. */
	stopped: boolean;
}

export interface SessionStore {
	read(world: string): Promise<Session | null>;
	write(session: Session): Promise<void>;
	forget(recordingId: string): Promise<void>;
	/** Deletes everything, the key included. */
	clear(): Promise<void>;
}

const nameOf = (account: string) => `canonry-recording:${account}`;

function done<T>(request: IDBRequest<T>): Promise<T> {
	const { promise, resolve, reject } = Promise.withResolvers<T>();
	request.onsuccess = () => resolve(request.result);
	request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
	return promise;
}

function finished(tx: IDBTransaction): Promise<void> {
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	tx.oncomplete = () => resolve();
	tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('IndexedDB'));
	return promise;
}

type Stored = Omit<Queued, 'key' | 'item'> & {
	key?: number;
	sound: 0 | 1;
	item: Item;
	/** Of the sealed sound, or of an act's sealed body. */
	iv?: Uint8Array<ArrayBuffer>;
	sealed?: ArrayBuffer;
};

export class BrowserStore implements OutboxStore, SessionStore {
	private opened: Promise<IDBDatabase> | null = null;
	private sealing: Promise<CryptoKey> | null = null;

	constructor(private readonly account: string) {}

	private db(): Promise<IDBDatabase> {
		if (!this.opened) {
			const request = indexedDB.open(nameOf(this.account), 1);
			request.onupgradeneeded = () => {
				const db = request.result;
				const outbox = db.createObjectStore('outbox', { keyPath: 'key', autoIncrement: true });
				outbox.createIndex('recording', 'recordingId');
				outbox.createIndex('sound', 'sound');
				db.createObjectStore('session', { keyPath: 'recordingId' });
				db.createObjectStore('key');
			};
			this.opened = done(request).then((db) => {
				// Another tab deletes it at sign out.
				db.onversionchange = () => this.close(db);
				return db;
			});
		}
		return this.opened;
	}

	private close(db: IDBDatabase): void {
		db.close();
		this.opened = null;
		this.sealing = null;
	}

	private async store(name: string, mode: IDBTransactionMode = 'readonly') {
		return (await this.db()).transaction(name, mode).objectStore(name);
	}

	/** Made once and kept as a key object the page can use and never export. */
	private key(): Promise<CryptoKey> {
		this.sealing ??= (async () => {
			const kept = await done<CryptoKey | undefined>((await this.store('key')).get('seal'));
			if (kept) return kept;
			const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
				'encrypt',
				'decrypt'
			]);
			try {
				await done((await this.store('key', 'readwrite')).add(made, 'seal'));
				return made;
			} catch {
				// Another tab made it first.
				return done<CryptoKey>((await this.store('key')).get('seal'));
			}
		})();
		return this.sealing;
	}

	private async seal(plain: BufferSource) {
		const iv = crypto.getRandomValues(new Uint8Array(12));
		const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.key(), plain);
		return { iv, sealed };
	}

	private async unseal(iv: Uint8Array<ArrayBuffer>, sealed: ArrayBuffer) {
		return crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await this.key(), sealed);
	}

	async add(recordingId: string, world: string, item: Item): Promise<void> {
		let stored: Stored;
		if (item.kind === 'chunk') {
			const { iv, sealed } = await this.seal(item.bytes);
			stored = { recordingId, world, sound: 1, iv, item: { ...item, bytes: sealed } };
		} else {
			const { iv, sealed } = await this.seal(new TextEncoder().encode(JSON.stringify(item.body)));
			stored = { recordingId, world, sound: 0, iv, sealed, item: { ...item, body: {} } };
		}
		const store = await this.store('outbox', 'readwrite');
		store.add(stored);
		await finished(store.transaction);
	}

	/** The key of each recording's oldest item. */
	private async heads(): Promise<{ recordingId: string; key: number }[]> {
		const index = (await this.store('outbox')).index('recording');
		const request = index.openKeyCursor(null, 'nextunique');
		const found: { recordingId: string; key: number }[] = [];
		const { promise, resolve, reject } = Promise.withResolvers<typeof found>();
		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) return resolve(found);
			found.push({ recordingId: cursor.key as string, key: cursor.primaryKey as number });
			cursor.continue();
		};
		request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
		return promise;
	}

	private async item(key: number): Promise<Stored & { key: number }> {
		return done((await this.store('outbox')).get(key));
	}

	async first(skip?: ReadonlySet<string>): Promise<Queued | null> {
		const heads = (await this.heads()).filter((one) => !skip?.has(one.recordingId));
		if (heads.length === 0) return null;
		const stored = await this.item(Math.min(...heads.map((one) => one.key)));
		const { key, recordingId, world, item, iv, sealed } = stored;
		if (item.kind === 'chunk') {
			const bytes = await this.unseal(iv!, item.bytes);
			return { key, recordingId, world, item: { ...item, bytes } };
		}
		const body = JSON.parse(new TextDecoder().decode(await this.unseal(iv!, sealed!))) as Record<
			string,
			unknown
		>;
		return { key, recordingId, world, item: { ...item, body } };
	}

	async remove(key: number): Promise<void> {
		const store = await this.store('outbox', 'readwrite');
		store.delete(key);
		await finished(store.transaction);
	}

	async drop(recordingId: string): Promise<void> {
		const store = await this.store('outbox', 'readwrite');
		const keys = await done(store.index('recording').getAllKeys(recordingId));
		for (const key of keys) store.delete(key);
		await finished(store.transaction);
		await this.forget(recordingId);
	}

	async cut(recordingId: string, cuts: readonly Cut[]): Promise<Forgone[]> {
		const store = await this.store('outbox', 'readwrite');
		const gone: Forgone[] = [];
		const request = store.index('recording').openCursor(recordingId);
		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) return;
			const { item } = cursor.value as Stored;
			if (item.kind === 'chunk' && cutAway(item, cuts)) {
				const { track, segment, seq } = item;
				gone.push({ track, segment, seq });
				cursor.delete();
			}
			cursor.continue();
		};
		await finished(store.transaction);
		return gone;
	}

	async trim(recordingId: string, gone: Forgone): Promise<void> {
		const acts = await done<(Stored & { key: number })[]>(
			(await this.store('outbox')).index('sound').getAll(0)
		);
		for (const stored of acts) {
			const { item } = stored;
			if (stored.recordingId !== recordingId || item.kind !== 'event' || item.action !== 'stop') {
				continue;
			}
			const body = JSON.parse(
				new TextDecoder().decode(await this.unseal(stored.iv!, stored.sealed!))
			) as Record<string, unknown>;
			const next = trimmed({ ...item, body }, gone) as Extract<Item, { kind: 'event' }>;
			const { iv, sealed } = await this.seal(new TextEncoder().encode(JSON.stringify(next.body)));
			const store = await this.store('outbox', 'readwrite');
			store.put({ ...stored, iv, sealed });
			await finished(store.transaction);
		}
	}

	async chunks(): Promise<number> {
		return done((await this.store('outbox')).index('sound').count(1));
	}

	async waiting(): Promise<Waiting[]> {
		const heads = await this.heads();
		const acts = await done<Stored[]>((await this.store('outbox')).index('sound').getAll(0));
		return Promise.all(
			heads.map(async ({ recordingId, key }) => {
				const index = (await this.store('outbox')).index('recording');
				const total = await done(index.count(recordingId));
				const events = acts.flatMap((one) =>
					one.recordingId === recordingId && one.item.kind === 'event' ? [one.item.action] : []
				);
				const { world } = await this.item(key);
				return { recordingId, world, chunks: total - events.length, events };
			})
		);
	}

	async read(world: string): Promise<Session | null> {
		const all = await done<Session[]>((await this.store('session')).getAll());
		return all.findLast((one) => one.world === world && !one.stopped) ?? null;
	}

	async write(session: Session): Promise<void> {
		const store = await this.store('session', 'readwrite');
		store.put(session);
		await finished(store.transaction);
	}

	async forget(recordingId: string): Promise<void> {
		const store = await this.store('session', 'readwrite');
		store.delete(recordingId);
		await finished(store.transaction);
	}

	async clear(): Promise<void> {
		if (this.opened) this.close(await this.opened);
		await done(indexedDB.deleteDatabase(nameOf(this.account)));
	}
}

/** What an account still has on this browser to send, without making its database. */
export async function unsentOf(account: string): Promise<Waiting[]> {
	const databases = await indexedDB.databases?.();
	if (databases && !databases.some((one) => one.name === nameOf(account))) return [];
	return new BrowserStore(account).waiting();
}

/** Deletes what an account has of recordings on this browser: its account is gone. */
export async function forgetRecordingsOf(account: string): Promise<void> {
	if (typeof indexedDB !== 'undefined') await new BrowserStore(account).clear();
}
