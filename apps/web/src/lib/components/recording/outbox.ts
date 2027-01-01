/**
 * LOR-2284: what the device captured and the server has not taken yet. Everything goes in one line,
 * sound and what the GM did alike, and each recording's part leaves in the order it happened: a
 * resume before the sound recorded after it, the end after the last of it. Nothing leaves the line
 * until the server has it or will never keep it, so a lost network, a reload or a crash lose
 * nothing. A recording the server will not take for now is set aside, and the others go on.
 */

export type Action = 'pause' | 'resume' | 'interrupted' | 'mark' | 'note' | 'stop' | 'discard';

export type Item =
	| {
			kind: 'chunk';
			track: number;
			segment: number;
			seq: number;
			/** Where the segment starts, from the start of the recording. */
			startMs: number;
			/** The moments of the recording a live chunk's own sound lies between. */
			fromMs?: number;
			toMs?: number;
			/** The device that captured it. */
			holder?: string | undefined;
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

/** What one recording still has on this device. */
export interface Waiting {
	recordingId: string;
	world: string;
	chunks: number;
	events: Action[];
}

/** A stretch an answer to the consent question closed to recording. */
export interface Cut {
	atMs: number;
	endMs: number | null;
}

/** A piece of sound this device will never send: the end must not ask the server for it. */
export interface Forgone {
	track: number;
	segment: number;
	seq: number;
}

/** A queued end without the pieces from `gone` on. */
export function trimmed(item: Item, { track, segment, seq }: Forgone): Item {
	if (item.kind !== 'event' || item.action !== 'stop') return item;
	const segments = (item.body.segments ?? []) as (Forgone & { chunks: number })[];
	return {
		...item,
		body: {
			...item.body,
			segments: segments.map((one) =>
				one.track === track && one.segment === segment
					? { ...one, chunks: Math.min(one.chunks, seq) }
					: one
			)
		}
	};
}

/** The device's clock for a moment of the recording runs behind the server's by about one trip. */
const CLOCK_SKEW_MS = 1000;

/** Whether a chunk holds sound an answer closed: the server's own rule. */
export const cutAway = (item: Item, cuts: readonly Cut[]) =>
	item.kind === 'chunk' &&
	cuts.some(
		(cut) =>
			(item.toMs ?? 0) > cut.atMs - CLOCK_SKEW_MS && (item.fromMs ?? 0) < (cut.endMs ?? Infinity)
	);

export interface OutboxStore {
	add(recordingId: string, world: string, item: Item): Promise<void>;
	/** The oldest item of a recording not in `skip`. */
	first(skip?: ReadonlySet<string>): Promise<Queued | null>;
	remove(key: number): Promise<void>;
	/** Everything of one recording. */
	drop(recordingId: string): Promise<void>;
	/** Deletes the sound of a recording captured inside `cuts`, and says which pieces went. */
	cut(recordingId: string, cuts: readonly Cut[]): Promise<Forgone[]>;
	/** Takes a piece that went, and what followed it in its segment, off a queued end. */
	trim(recordingId: string, gone: Forgone): Promise<void>;
	/** How many pieces of sound wait. */
	chunks(): Promise<number>;
	waiting(): Promise<Waiting[]>;
}

/** What the server answered: the status, its refusal code and, for sound, the recording's state. */
export interface Reply {
	status: number;
	code?: string | undefined;
	state?: string | undefined;
}

/** Why something was let go: the server will never keep it. */
export type Lost = 'closed' | 'refused' | 'consent' | 'paused' | 'taken';

/** Why a recording is set aside, kept on the device. */
export type Aside = 'signedOut' | 'aiOff' | 'full' | 'damaged' | 'server';

export interface SenderHooks {
	/** A piece of sound or an act arrived. */
	sent(queued: Queued, reply: Reply): void;
	/** Something the server will not take was let go. */
	lost(queued: Queued, why: Lost): void;
	/** The line is stuck: no network, or the server does not know this browser any more. */
	stuck(why: 'network' | 'signedOut'): void;
	aside(recordingId: string, why: Aside): void;
	/** Nothing waits that can be sent now. */
	idle(setAside: number): void;
	/** What may no longer be kept of a recording, asked after the server was out of reach. */
	gate?(queued: Queued): Promise<Cut[]>;
	forgone?(recordingId: string, gone: Forgone): void;
}

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15_000];
/** Tries of a damaged send, and of one the server fails on, before the recording is set aside. */
const DAMAGED_TRIES = 3;
const FAILED_TRIES = 5;

export class Sender {
	private running: Promise<void> | null = null;
	private wake: (() => void) | null = null;
	private again = false;
	private halted = false;
	/** Recordings asked about since the server was last out of reach. */
	private asked = new Set<string>();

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
		if (this.halted) return Promise.resolve();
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

	private async forgo(recordingId: string, gone: Forgone): Promise<void> {
		await this.store.trim(recordingId, gone);
		this.hooks.forgone?.(recordingId, gone);
	}

	/** Sends nothing more: the account's line is gone or another's is used. */
	halt(): void {
		this.halted = true;
		this.wake?.();
	}

	private async drain(): Promise<void> {
		let failures = 0;
		const skip = new Set<string>();
		for (;;) {
			if (this.halted) return;
			const queued = await this.store.first(skip);
			if (!queued) return this.hooks.idle(skip.size);
			const { recordingId, item } = queued;
			let reply: Reply | null;
			try {
				if (item.kind === 'chunk' && this.hooks.gate && !this.asked.has(recordingId)) {
					const cuts = await this.hooks.gate(queued);
					this.asked.add(recordingId);
					if (cuts.length > 0) {
						for (const gone of await this.store.cut(recordingId, cuts)) {
							await this.forgo(recordingId, gone);
						}
						continue;
					}
				}
				reply = await this.send(queued);
			} catch {
				reply = null;
			}
			const verdict = judge(queued, reply, failures);
			if (verdict.do === 'sent') {
				failures = 0;
				await this.store.remove(queued.key);
				this.hooks.sent(queued, reply!);
			} else if (verdict.do === 'gone') {
				failures = 0;
				await this.store.drop(recordingId);
			} else if (verdict.do === 'let go') {
				failures = 0;
				await this.store.remove(queued.key);
				// Refused for good by an answer, a pause or another device: never asked for again.
				if (item.kind === 'chunk' && verdict.why !== 'closed' && verdict.why !== 'refused') {
					await this.forgo(recordingId, item);
				}
				this.hooks.lost(queued, verdict.why);
			} else if (verdict.do === 'aside') {
				failures = 0;
				skip.add(recordingId);
				if (verdict.why === 'signedOut') this.hooks.stuck('signedOut');
				this.hooks.aside(recordingId, verdict.why);
			} else {
				this.asked.clear();
				this.hooks.stuck('network');
				await this.wait(BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)]!, (done) => {
					this.wake = done;
				});
				this.wake = null;
				failures++;
			}
		}
	}
}

type Verdict =
	{ do: 'sent' | 'retry' | 'gone' } | { do: 'let go'; why: Lost } | { do: 'aside'; why: Aside };

const REFUSALS: Partial<Record<string, Lost>> = {
	consent: 'consent',
	paused: 'paused',
	taken: 'taken'
};

/** What one answer means for the item at the head of the line. */
function judge(queued: Queued, reply: Reply | null, failures: number): Verdict {
	if (!reply) return { do: 'retry' };
	const { status, code } = reply;
	if (status < 300) return { do: 'sent' };
	// The engine says the recording is gone. A 404 with no code is a browser the server does not
	// take it from: signed out, or somebody else's. The sound stays until the GM signs in again.
	if (status === 404) {
		return code === 'notFound' ? { do: 'gone' } : { do: 'aside', why: 'signedOut' };
	}
	if (status === 401) return { do: 'aside', why: 'signedOut' };
	if (status === 403) return { do: 'aside', why: code === 'aiOff' ? 'aiOff' : 'signedOut' };
	if (status === 409) {
		const why = code ? REFUSALS[code] : undefined;
		if (why) return { do: 'let go', why };
		// An act the recording no longer allows, a number already used, or no more sound at all.
		return {
			do: 'let go',
			why: queued.item.kind === 'event' || code === 'conflict' ? 'refused' : 'closed'
		};
	}
	if (status === 413) return { do: 'aside', why: 'full' };
	// A send that arrived damaged, or that the server fails on, is sent again a few times.
	if (status === 400) {
		return failures < DAMAGED_TRIES ? { do: 'retry' } : { do: 'aside', why: 'damaged' };
	}
	return failures < FAILED_TRIES ? { do: 'retry' } : { do: 'aside', why: 'server' };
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
	first(skip?: ReadonlySet<string>): Promise<Queued | null> {
		return Promise.resolve(this.items.find((one) => !skip?.has(one.recordingId)) ?? null);
	}
	remove(key: number): Promise<void> {
		this.items = this.items.filter((one) => one.key !== key);
		return Promise.resolve();
	}
	drop(recordingId: string): Promise<void> {
		this.items = this.items.filter((one) => one.recordingId !== recordingId);
		return Promise.resolve();
	}
	cut(recordingId: string, cuts: readonly Cut[]): Promise<Forgone[]> {
		const gone: Forgone[] = [];
		this.items = this.items.filter(({ recordingId: of, item }) => {
			if (of !== recordingId || item.kind !== 'chunk' || !cutAway(item, cuts)) return true;
			gone.push(item);
			return false;
		});
		return Promise.resolve(gone);
	}
	trim(recordingId: string, gone: Forgone): Promise<void> {
		for (const one of this.items) {
			if (one.recordingId === recordingId) one.item = trimmed(one.item, gone);
		}
		return Promise.resolve();
	}
	chunks(): Promise<number> {
		return Promise.resolve(this.items.filter((one) => one.item.kind === 'chunk').length);
	}
	waiting(): Promise<Waiting[]> {
		const found = new Map<string, Waiting>();
		for (const { recordingId, world, item } of this.items) {
			let one = found.get(recordingId);
			if (!one) found.set(recordingId, (one = { recordingId, world, chunks: 0, events: [] }));
			if (item.kind === 'chunk') one.chunks++;
			else one.events.push(item.action);
		}
		return Promise.resolve([...found.values()]);
	}
}
