/**
 * What the GM did that the server does not have yet (LOR-2283). It lives on this device until
 * the server answers for it, so closing, reloading or losing the network loses nothing, and it
 * is sent again in the order it was done, each once: the server files an id one time.
 *
 * Every tab of the desk shares the one queue in storage. Each thing waiting has a key of its
 * own, so a tab that writes never rewrites another's, and one tab sends at a time.
 */
import type { Action } from './evening.ts';

export interface Waiting {
	action: Action;
	/** Why the server refused it; `null` while it only has not arrived. */
	refused: string | null;
	/** How often the server answered it with a failure of its own. */
	failures?: number;
}

export type Sent =
	/** The server has them, as it filed them. `joined`: the evening a start found already
	 * running, which what was done here belongs to. */
	| { ok: true; actions: Action[]; joined?: string }
	/** No network, or with `answered` a server that failed on it. */
	| { ok: false; offline: true; answered?: string }
	| { ok: false; offline: false; message: string };

export type QueueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/** After this many failures of the server on one action it is shown, to be sent again or
 * dropped, and the rest goes on. */
const FAILURES = 5;

const PREFIX = 'canonry:desk:';

export const queuePrefix = (userId: string, universeSlug: string) =>
	`${PREFIX}${userId}:${universeSlug}:q:`;

/** The worlds of a user that hold something to send. */
export function waitingWorlds(storage: QueueStore, userId: string): Map<string, number> {
	const worlds = new Map<string, number>();
	const own = `${PREFIX}${userId}:`;
	for (let i = 0; i < storage.length; i++) {
		const key = storage.key(i);
		if (!key?.startsWith(own)) continue;
		const slug = key.slice(own.length).split(':q:')[0];
		worlds.set(slug, (worlds.get(slug) ?? 0) + 1);
	}
	return worlds;
}

/** Storage that is off or full: this tab's own memory is all there is. */
function memory(): QueueStore {
	const kept = new Map<string, string>();
	return {
		get length() {
			return kept.size;
		},
		key: (i) => [...kept.keys()][i] ?? null,
		getItem: (key) => kept.get(key) ?? null,
		setItem: (key, value) => void kept.set(key, value),
		removeItem: (key) => void kept.delete(key)
	};
}

let order = 0;

export class DeskQueue {
	#sending: Promise<void> | null = null;
	#spare: QueueStore | null = null;
	readonly #prefix: string;
	readonly #storage: () => QueueStore | null;
	readonly #send: (action: Action) => Promise<Sent>;
	readonly #changed: (waiting: Waiting[], filed: Action[], joined?: string) => void;

	/** Per account and world, so two accounts on one device never read each other's. */
	constructor(options: {
		userId: string;
		universeSlug: string;
		send: (action: Action) => Promise<Sent>;
		changed: (waiting: Waiting[], filed: Action[], joined?: string) => void;
		storage?: () => QueueStore | null;
	}) {
		this.#prefix = queuePrefix(options.userId, options.universeSlug);
		this.#storage = options.storage ?? (() => localStorage);
		this.#send = options.send;
		this.#changed = options.changed;
	}

	/** What this device holds, from before and from its other tabs, in the order it was done. */
	restore(): Waiting[] {
		const waiting = this.#read().map(([, one]) => one);
		this.#changed(waiting, []);
		return waiting;
	}

	/** Whether a key of storage is one of this queue's. */
	holds(key: string | null): boolean {
		return key?.startsWith(this.#prefix) ?? false;
	}

	add(action: Action): Promise<void> {
		// Time first, then this tab's own count for two in one instant: keys sort as done.
		const at = `${Date.now().toString().padStart(15, '0')}-${String(order++).padStart(6, '0')}`;
		this.#write(`${this.#prefix}${at}-${action.id}`, { action, refused: null });
		this.restore();
		return this.flush();
	}

	/** Sends what waits, one after the other. One call runs at a time, in one tab at a time. */
	flush(): Promise<void> {
		this.#sending ??= this.#locked(() => this.#run()).finally(() => (this.#sending = null));
		return this.#sending;
	}

	/** A refused one, dropped by the GM. */
	drop(id: string): void {
		for (const [key, one] of this.#read()) if (one.action.id === id) this.#remove(key);
		this.restore();
	}

	/** Refused ones are tried again: the GM pressed for it, over whatever is newer. */
	retry(): Promise<void> {
		for (const [key, one] of this.#read()) {
			if (one.refused === null) continue;
			const { action } = one;
			const again =
				action.kind === 'start' || action.kind === 'place' ? { ...action, anyway: true } : action;
			this.#write(key, { action: again, refused: null });
		}
		this.restore();
		return this.flush();
	}

	async #locked(run: () => Promise<void>): Promise<void> {
		const locks = globalThis.navigator?.locks;
		if (locks) await locks.request(this.#prefix, run);
		else await run();
	}

	async #run() {
		for (;;) {
			const next = this.#read().find(([, one]) => one.refused === null);
			if (!next) return;
			const [key, one] = next;
			const sent = await this.#send(one.action);
			if (sent.ok) {
				this.#remove(key);
				if (sent.joined) this.#move(one.action.evening, sent.joined);
			} else if (!sent.offline) this.#write(key, { ...one, refused: sent.message });
			else {
				if (sent.answered === undefined) return;
				const failures = (one.failures ?? 0) + 1;
				const refused = failures >= FAILURES ? sent.answered : null;
				this.#write(key, { ...one, failures, refused });
				this.restore();
				if (refused === null) return;
				continue;
			}
			const waiting = this.#read().map(([, kept]) => kept);
			this.#changed(waiting, sent.ok ? sent.actions : [], sent.ok ? sent.joined : undefined);
		}
	}

	/** What was done in an evening that turned out to be another is done in that one. */
	#move(from: string, to: string): void {
		for (const [key, one] of this.#read()) {
			if (one.action.evening !== from) continue;
			this.#write(key, { ...one, action: { ...one.action, evening: to } });
		}
	}

	#store(): QueueStore {
		if (this.#spare) return this.#spare;
		try {
			const storage = this.#storage();
			if (storage) return storage;
		} catch {
			// Storage off.
		}
		return (this.#spare = memory());
	}

	#read(): [string, Waiting][] {
		const storage = this.#store();
		const found: [string, Waiting][] = [];
		for (let i = 0; i < storage.length; i++) {
			const key = storage.key(i);
			if (!key?.startsWith(this.#prefix)) continue;
			try {
				found.push([key, JSON.parse(storage.getItem(key)!) as Waiting]);
			} catch {
				// Unreadable: left where it is.
			}
		}
		return found.sort(([a], [b]) => (a < b ? -1 : 1));
	}

	#write(key: string, one: Waiting): void {
		try {
			this.#store().setItem(key, JSON.stringify(one));
		} catch {
			// Full: kept in this tab from here on.
			const spare = memory();
			for (const [kept, value] of this.#read()) spare.setItem(kept, JSON.stringify(value));
			spare.setItem(key, JSON.stringify(one));
			this.#spare = spare;
		}
	}

	#remove(key: string): void {
		this.#store().removeItem(key);
	}
}

/** Takes an account's desk off this browser at sign-out: what waited to be sent, what was typed
 * and what the screen covered. Without an account, everybody's. */
export function forgetDesk(storage: QueueStore, userId?: string): void {
	const own = userId ? `${userId}:` : '';
	const prefixes = [
		'desk',
		'desk-log',
		'desk-text',
		'desk-stopped',
		'desk-cover',
		'desk-used',
		'table-note'
	];
	const doomed: string[] = [];
	for (let i = 0; i < storage.length; i++) {
		const key = storage.key(i);
		if (key && prefixes.some((prefix) => key.startsWith(`canonry:${prefix}:${own}`))) {
			doomed.push(key);
		}
	}
	for (const key of doomed) storage.removeItem(key);
}
