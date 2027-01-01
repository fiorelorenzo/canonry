/**
 * LOR-2284: what the device captured and the server has not taken yet. Everything goes in one line,
 * sound and what the GM did alike, and leaves in the order it happened: a resume before the sound
 * recorded after it, the end after the last of it. Nothing leaves the line until the server has it,
 * so a lost network, a reload or a crash lose nothing.
 */

export type Action = 'pause' | 'resume' | 'interrupted' | 'mark' | 'note' | 'stop';

export type Item =
	| {
			kind: 'chunk';
			track: number;
			segment: number;
			seq: number;
			/** Where the segment starts, from the start of the recording. */
			startMs: number;
			bytes: ArrayBuffer;
			/** An uploaded file's name. */
			name?: string | undefined;
	  }
	| { kind: 'event'; action: Action; body: Record<string, unknown> };

export interface Queued {
	key: number;
	recordingId: string;
	world: string;
	item: Item;
}

export interface OutboxStore {
	add(recordingId: string, world: string, item: Item): Promise<void>;
	/** The oldest item still here. */
	first(): Promise<Queued | null>;
	remove(key: number): Promise<void>;
	/** Everything of one recording. */
	drop(recordingId: string): Promise<void>;
	/** How many pieces of sound wait. */
	chunks(): Promise<number>;
}

/** What the server answered: the status, its refusal code and, for sound, the recording's state. */
export interface Reply {
	status: number;
	code?: string | undefined;
	state?: string | undefined;
}

export type Lost = 'closed' | 'refused';

export interface SenderHooks {
	/** A piece of sound or an act arrived. */
	sent(queued: Queued, reply: Reply): void;
	/** Something the server will not take was let go. */
	lost(queued: Queued, why: Lost): void;
	/** The line is stuck: no network, or the server does not know this browser any more. */
	stuck(why: 'network' | 'signedOut'): void;
	/** Nothing waits. */
	idle(): void;
}

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15_000];

export class Sender {
	private running: Promise<void> | null = null;
	private wake: (() => void) | null = null;
	private again = false;

	constructor(
		private readonly store: OutboxStore,
		private readonly send: (queued: Queued) => Promise<Reply>,
		private readonly hooks: SenderHooks,
		private readonly wait: (ms: number, wake: (done: () => void) => void) => Promise<void> = sleep,
		/** One sender at a time, across the tabs of this browser. */
		private readonly exclusive: (work: () => Promise<void>) => Promise<void> = (work) => work()
	) {}

	/** Sends what waits; safe to call at any time, and it cuts a pause between tries short. */
	kick(): Promise<void> {
		this.wake?.();
		if (this.running) {
			this.again = true;
			return this.running;
		}
		this.running = this.exclusive(() => this.drain()).finally(() => {
			this.running = null;
			if (this.again) {
				this.again = false;
				void this.kick();
			}
		});
		return this.running;
	}

	private async drain(): Promise<void> {
		let failures = 0;
		for (;;) {
			const queued = await this.store.first();
			if (!queued) return this.hooks.idle();
			let reply: Reply | null;
			try {
				reply = await this.send(queued);
			} catch {
				reply = null;
			}
			const verdict = judge(queued, reply, failures);
			if (verdict === 'sent') {
				failures = 0;
				await this.store.remove(queued.key);
				this.hooks.sent(queued, reply!);
			} else if (verdict === 'gone') {
				failures = 0;
				await this.store.drop(queued.recordingId);
			} else if (verdict === 'closed' || verdict === 'refused') {
				failures = 0;
				await this.store.remove(queued.key);
				this.hooks.lost(queued, verdict);
			} else {
				this.hooks.stuck(verdict === 'signedOut' ? 'signedOut' : 'network');
				await this.wait(BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)]!, (done) => {
					this.wake = done;
				});
				this.wake = null;
				failures++;
			}
		}
	}
}

type Verdict = 'sent' | 'retry' | 'signedOut' | 'gone' | 'closed' | 'refused';

/** What one answer means for the item at the head of the line. */
function judge(queued: Queued, reply: Reply | null, failures: number): Verdict {
	if (!reply) return 'retry';
	const { status, code } = reply;
	if (status < 300) return 'sent';
	// The engine says the recording is gone. A 404 with no code is a signed out browser: the sound
	// stays until the GM signs in again.
	if (status === 404) return code === 'notFound' ? 'gone' : 'signedOut';
	if (status === 401) return 'signedOut';
	if (status === 409) {
		// A run that started inside a pause: nothing of it is kept.
		if (queued.item.kind === 'event' || code === 'paused') return 'refused';
		return 'closed';
	}
	if (status === 413) return 'closed';
	// A send that arrived damaged is sent again, a few times.
	if (status === 400) return failures < 3 ? 'retry' : 'refused';
	return 'retry';
}

function sleep(ms: number, wake: (done: () => void) => void): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	const timer = setTimeout(resolve, ms);
	wake(() => {
		clearTimeout(timer);
		resolve();
	});
	return promise;
}

/** The line in memory: what the tests use, and a browser that refuses IndexedDB. */
export class MemoryOutbox implements OutboxStore {
	private items: Queued[] = [];
	private next = 1;

	add(recordingId: string, world: string, item: Item): Promise<void> {
		this.items.push({ key: this.next++, recordingId, world, item });
		return Promise.resolve();
	}
	first(): Promise<Queued | null> {
		return Promise.resolve(this.items[0] ?? null);
	}
	remove(key: number): Promise<void> {
		this.items = this.items.filter((one) => one.key !== key);
		return Promise.resolve();
	}
	drop(recordingId: string): Promise<void> {
		this.items = this.items.filter((one) => one.recordingId !== recordingId);
		return Promise.resolve();
	}
	chunks(): Promise<number> {
		return Promise.resolve(this.items.filter((one) => one.item.kind === 'chunk').length);
	}
}
