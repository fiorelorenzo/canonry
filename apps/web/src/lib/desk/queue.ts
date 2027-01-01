/**
 * What the GM did that the server does not have yet (LOR-2283). It lives on this device until
 * the server answers for it, so closing, reloading or losing the network loses nothing, and it
 * is sent again in the order it was done, each once: the server files an id one time.
 */
import type { Action } from './evening.ts';

export interface Waiting {
	action: Action;
	/** Why the server refused it; `null` while it only has not arrived. */
	refused: string | null;
}

export type Sent =
	/** The server has them, as it filed them. */
	| { ok: true; actions: Action[] }
	| { ok: false; offline: true }
	| { ok: false; offline: false; message: string };

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class DeskQueue {
	#waiting: Waiting[] = [];
	#sending: Promise<void> | null = null;
	readonly #key: string;
	readonly #storage: () => Store | null;
	readonly #send: (action: Action) => Promise<Sent>;
	readonly #changed: (waiting: Waiting[], filed: Action[]) => void;

	/** Per account and world, so two accounts on one device never read each other's. */
	constructor(options: {
		userId: string;
		universeSlug: string;
		send: (action: Action) => Promise<Sent>;
		changed: (waiting: Waiting[], filed: Action[]) => void;
		storage?: () => Store | null;
	}) {
		this.#key = `canonry:desk:${options.userId}:${options.universeSlug}`;
		this.#storage = options.storage ?? (() => localStorage);
		this.#send = options.send;
		this.#changed = options.changed;
	}

	/** What this device still holds from before. */
	restore(): Waiting[] {
		try {
			const kept = this.#storage()?.getItem(this.#key);
			const parsed: unknown = kept ? JSON.parse(kept) : [];
			if (Array.isArray(parsed)) this.#waiting = parsed as Waiting[];
		} catch {
			// Storage off or unreadable: what is in memory is all there is.
		}
		this.#changed(this.#waiting, []);
		return this.#waiting;
	}

	add(action: Action): Promise<void> {
		this.#waiting = [...this.#waiting, { action, refused: null }];
		this.#keep();
		this.#changed(this.#waiting, []);
		return this.flush();
	}

	/** Sends what waits, one after the other. One call runs at a time. */
	flush(): Promise<void> {
		this.#sending ??= this.#run().finally(() => (this.#sending = null));
		return this.#sending;
	}

	/** A refused one, dropped by the GM. */
	drop(id: string): void {
		this.#waiting = this.#waiting.filter((one) => one.action.id !== id);
		this.#keep();
		this.#changed(this.#waiting, []);
	}

	/** Refused ones are tried again: the GM pressed for it. */
	retry(): Promise<void> {
		this.#waiting = this.#waiting.map((one) => ({ ...one, refused: null }));
		return this.flush();
	}

	async #run() {
		for (;;) {
			const next = this.#waiting.find((one) => one.refused === null);
			if (!next) return;
			const sent = await this.#send(next.action);
			if (!sent.ok && sent.offline) return;
			if (sent.ok) {
				this.#waiting = this.#waiting.filter((one) => one.action.id !== next.action.id);
			} else {
				this.#waiting = this.#waiting.map((one) =>
					one.action.id === next.action.id ? { ...one, refused: sent.message } : one
				);
			}
			this.#keep();
			this.#changed(this.#waiting, sent.ok ? sent.actions : []);
		}
	}

	#keep(): void {
		try {
			if (this.#waiting.length) this.#storage()?.setItem(this.#key, JSON.stringify(this.#waiting));
			else this.#storage()?.removeItem(this.#key);
		} catch {
			// Same as `restore`.
		}
	}
}
