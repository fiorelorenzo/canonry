/**
 * LOR-2284: the line of `outbox.ts` and the open recording, in IndexedDB. The sound is sealed with
 * a key this browser makes and cannot read out, and each piece is gone once the server has it.
 */
import type { Item, OutboxStore, Queued } from './outbox.ts';

/** What a reload or a crash needs to go on with a recording. */
export interface Session {
	recordingId: string;
	world: string;
	sessionEntityId: string | null;
	/** This browser's clock when the server started the recording. */
	startedAt: number;
	mode: 'room' | 'call';
	deviceId: string | null;
	/** Chunks captured per "track/segment": what the end says the server should have. */
	captured: Record<string, number>;
	/** The next segment number of each track. */
	segments: Record<string, number>;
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
}

const NAME = 'canonry-recording';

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
	iv?: Uint8Array<ArrayBuffer>;
};

export class BrowserStore implements OutboxStore, SessionStore {
	private opened: Promise<IDBDatabase> | null = null;
	private sealing: Promise<CryptoKey> | null = null;

	private db(): Promise<IDBDatabase> {
		if (!this.opened) {
			const request = indexedDB.open(NAME, 1);
			request.onupgradeneeded = () => {
				const db = request.result;
				const outbox = db.createObjectStore('outbox', { keyPath: 'key', autoIncrement: true });
				outbox.createIndex('recording', 'recordingId');
				outbox.createIndex('sound', 'sound');
				db.createObjectStore('session', { keyPath: 'recordingId' });
				db.createObjectStore('key');
			};
			this.opened = done(request);
		}
		return this.opened;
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

	async add(recordingId: string, world: string, item: Item): Promise<void> {
		let stored: Stored = { recordingId, world, item, sound: item.kind === 'chunk' ? 1 : 0 };
		if (item.kind === 'chunk') {
			const iv = crypto.getRandomValues(new Uint8Array(12));
			const bytes = await crypto.subtle.encrypt(
				{ name: 'AES-GCM', iv },
				await this.key(),
				item.bytes
			);
			stored = { ...stored, iv, item: { ...item, bytes } };
		}
		const store = await this.store('outbox', 'readwrite');
		store.add(stored);
		await finished(store.transaction);
	}

	async first(): Promise<Queued | null> {
		const cursor = await done((await this.store('outbox')).openCursor());
		if (!cursor) return null;
		const { key, recordingId, world, item, iv } = cursor.value as Stored & { key: number };
		if (item.kind !== 'chunk') return { key, recordingId, world, item };
		const bytes = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: iv! },
			await this.key(),
			item.bytes
		);
		return { key, recordingId, world, item: { ...item, bytes } };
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

	async chunks(): Promise<number> {
		return done((await this.store('outbox')).index('sound').count(1));
	}

	async read(world: string): Promise<Session | null> {
		const all = await done<Session[]>((await this.store('session')).getAll());
		return all.findLast((one) => one.world === world) ?? null;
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
}
