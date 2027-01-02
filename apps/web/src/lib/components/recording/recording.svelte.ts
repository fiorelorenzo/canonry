/**
 * LOR-2284: the recorder. One for the whole app, so that it goes on while the GM walks the world.
 * Sound is cut into runs of the browser's recorder (a segment each), every piece goes in the line
 * of `outbox.ts`, and what interrupts the sound is written in the same line as a gap.
 */
import { SvelteMap } from 'svelte/reactivity';
import { ApiError, httpApi, type Api, type RecordingList, type Status } from './api.ts';
import { browserPlatform, type Input, type Platform, type Run } from './capture.ts';
import {
	Sender,
	type Action,
	type Aside,
	type Cut,
	type Forgone,
	type Lost,
	type OutboxStore,
	type Queued,
	type Reply,
	type Waiting
} from './outbox.ts';
import { BrowserStore, type Session, type SessionStore } from './storage.ts';

export type RecorderState = 'off' | 'asking' | 'on' | 'paused' | 'trouble' | 'ending';
export type Trouble = 'silent' | 'muted' | 'unplugged' | 'permission' | 'storage';
export type Notice =
	| { kind: 'slept'; minutes: number }
	| { kind: 'switched'; label: string }
	| { kind: 'callEnded' }
	/** An answer to the consent question paused it. */
	| { kind: 'consent' }
	/** The server no longer takes sound for it. */
	| { kind: 'closed' }
	/** Another tab or device records it now. */
	| { kind: 'taken' };

/** Sound of a recording that is not going out, and why. */
export interface Unsent extends Waiting {
	why: Aside | 'off';
}

type Store = OutboxStore & SessionStore;

/** What the server answers a device that takes a recording over. */
interface Taken {
	state: Status['state'];
	elapsedMs: number;
	lastSignMs: number;
	segmentBase: number;
}

export interface Context {
	world: string;
	/** The signed-in account, whose sound is kept apart from every other's. */
	account: string;
	sessionEntityId: string | null;
	ended(recordingId: string): void;
}

/** Quieter than this for this long is no sound. */
const SOUND_RMS = 0.006;
export const SILENT_MS = 30_000;
/** No level and no piece for this long: the computer or the tab stood still. */
const STOPPED_MS = 12_000;
/** How long the end waits for the line before the GM moves on. */
const END_WAIT_MS = 4000;
/** How long signing out waits for the line. */
const LEAVE_WAIT_MS = 30_000;

const LIVE = ['recording', 'paused', 'interrupted'];
const MIC = 0;
const CALL = 1;

interface Lane {
	track: number;
	input: Input;
	run: Run | null;
	unlevel: (() => void) | null;
}

export interface Deps {
	platform: () => Platform;
	api: Api;
	store: (account: string) => Store;
	exclusive?: (account: string, work: () => Promise<void>) => Promise<void>;
}

export class Recorder {
	state = $state<RecorderState>('off');
	/** False until the stack says recording is switched on, and where it is not. */
	available = $state(false);
	elapsedMs = $state(0);
	/** How long since sound last arrived, said while nothing is heard. */
	quietMs = $state(0);
	level = $state(0);
	callLevel = $state(0);
	trouble = $state<Trouble | null>(null);
	notice = $state<Notice | null>(null);
	/** Why it is paused. */
	pausedBy = $state<'gm' | 'consent'>('gm');
	/** Pieces of sound still on this device, and why they wait. */
	waiting = $state(0);
	stuck = $state<'network' | 'signedOut' | null>(null);
	mode = $state<'room' | 'call'>('room');
	/** Whether the screen is kept awake. */
	awake = $state(true);
	battery = $state<number | null>(null);
	/** Marks taken, for the sign to answer each one. */
	marks = $state(0);
	/** A recording a reload or a crash left open on this device. Raw: the browser's storage
	 * cannot keep a proxy, and it is only ever replaced whole. */
	left = $state.raw<Session | null>(null);
	/** Another tab of this browser is recording what `left` names. */
	otherTab = $state(false);
	recordingId = $state<string | null>(null);
	/** The world of the recording that is on. */
	world = $state<string | null>(null);
	/** What waits on this device and is not going out. */
	unsent = $state.raw<Unsent[]>([]);
	/** Recordings discarded with no network, still to be told. */
	discarding = $state.raw<string[]>([]);

	private context: Context | null = null;
	private platform: Platform | null = null;
	private account: string | null = null;
	/** The account that signed out in this tab: nothing of it is opened again. */
	private signedOut: string | null = null;
	private storage: Store | null = null;
	private sender: Sender | null = null;
	private aside = new SvelteMap<string, Aside>();
	private waiters: (() => void)[] = [];
	private listening = false;
	private unhold: (() => void) | null = null;
	private strips = 0;
	private session: Session | null = null;
	private lanes: Lane[] = [];
	private line: Promise<void> = Promise.resolve();
	private stops: (() => void)[] = [];
	private unlock: (() => void) | null = null;
	private soundAt = 0;
	private aliveAt = 0;

	constructor(private readonly deps: Deps) {}

	private get browser(): Platform {
		return (this.platform ??= this.deps.platform());
	}

	/** Everything kept is the signed-in account's own. */
	private use(account: string): void {
		if (this.account === account) return;
		this.sender?.halt();
		this.account = account;
		this.storage = this.sender = null;
		this.aside.clear();
		this.unsent = [];
		this.discarding = [];
	}

	private get store(): Store {
		return (this.storage ??= this.deps.store(this.account!));
	}

	private get out(): Sender {
		if (!this.sender) {
			const account = this.account!;
			const store = this.store;
			const { exclusive } = this.deps;
			this.sender = new Sender(
				store,
				(queued) => this.deps.api.send(queued, account),
				{
					sent: (queued, reply) => this.sent(store, queued, reply),
					lost: (queued, why) => this.refused(queued, why),
					stuck: (why) => {
						this.stuck = why;
						void this.count();
						if (why === 'network') this.answerWaiters();
					},
					aside: (recordingId, why) => this.aside.set(recordingId, why),
					idle: (setAside) => {
						if (setAside === 0) {
							this.stuck = null;
							this.aside.clear();
						}
						void this.count()
							.then(() => this.look())
							.then(() => this.answerWaiters());
					},
					gate: (queued) => this.cuts(queued),
					forgone: (recordingId, gone) => this.forgone(recordingId, gone)
				},
				undefined,
				exclusive && ((work) => exclusive(account, work))
			);
			if (!this.listening) {
				this.listening = true;
				this.browser.onOnline(() => void this.sender?.kick());
			}
		}
		return this.sender;
	}

	private answerWaiters(): void {
		for (const resolve of this.waiters.splice(0)) resolve();
	}

	/** Sends what waits and answers once the line has been tried to its end, or after `ms`. */
	private async tried(ms: number): Promise<void> {
		const { promise, resolve } = Promise.withResolvers<void>();
		this.waiters.push(resolve);
		const cancel = this.browser.every(ms, resolve);
		void this.out.kick();
		await promise;
		cancel();
	}

	/** What an answer to the consent question closed since the server was last reached. */
	private async cuts({ world, recordingId }: Queued): Promise<Cut[]> {
		try {
			const status = await this.deps.api.status(world, recordingId);
			return status.events.filter((event) => event.kind === 'pause' && event.text === 'consent');
		} catch (error) {
			// A refusal is the send's to deal with; no answer at all is tried again.
			if (error instanceof ApiError) return [];
			throw error;
		}
	}

	/** Keeps with the recording that a piece will never be sent, so the end does not count it. */
	private forgone(recordingId: string, { track, segment, seq }: Forgone): void {
		const session = [this.session, this.left].find((one) => one?.recordingId === recordingId);
		if (!session) return;
		const key = `${track}/${segment}`;
		session.forgone = {
			...session.forgone,
			[key]: Math.min(seq, session.forgone?.[key] ?? seq)
		};
		void this.write(() => this.store.write(session));
	}

	private get live(): boolean {
		return this.state === 'on' || this.state === 'paused' || this.state === 'trouble';
	}

	/** Where the recorder is mounted: whether the stack records at all, and what a reload left. */
	async attach(context: Context): Promise<RecordingList | null> {
		if (context.account === this.signedOut) return null;
		if (!this.live) this.use(context.account);
		this.context = context;
		const list = await this.deps.api.list(context.world);
		// Signed out while the list was on its way.
		if (context.account === this.signedOut) return null;
		this.available = list !== null && list.aiOn;
		if (this.live) return list;
		if (this.available) void this.out.kick();
		const session = await this.store.read(context.world);
		this.left = null;
		this.otherTab = false;
		if (list && session) {
			const server = list.recordings.find((one) => one.id === session.recordingId)?.state;
			if (server && (LIVE.includes(server) || server === 'waiting_for_device')) {
				this.otherTab = await this.browser.held(session.recordingId);
				this.left = session;
			} else await this.store.forget(session.recordingId);
		}
		await this.look(list);
		return list;
	}

	private off: 'off' | 'aiOff' | null = null;

	/** Reads what is still on this device. */
	private async look(list?: RecordingList | null): Promise<void> {
		if (this.account === null) return;
		if (list !== undefined) this.off = !list ? 'off' : list.aiOn ? null : 'aiOff';
		const waiting = await this.store.waiting();
		this.discarding = waiting.flatMap((one) =>
			one.events.includes('discard') ? [one.recordingId] : []
		);
		this.unsent = waiting.flatMap((one) => {
			const why = this.aside.get(one.recordingId) ?? this.off;
			return why && one.chunks > 0 && one.recordingId !== this.recordingId ? [{ ...one, why }] : [];
		});
	}

	/** Tries again what was set aside, once the GM has signed in or made room. */
	async sendAgain(): Promise<void> {
		this.aside.clear();
		await this.tried(END_WAIT_MS);
		await this.look();
	}

	/**
	 * Deletes the sound of a recording still on this device. What the GM did stays in the line, so
	 * an evening ended is still ended on the server, with what arrived.
	 */
	async deleteUnsent(recordingId: string): Promise<void> {
		for (const gone of await this.store.cut(recordingId, [{ atMs: 0, endMs: null }])) {
			await this.store.trim(recordingId, gone);
			this.forgone(recordingId, gone);
		}
		this.aside.delete(recordingId);
		await this.count();
		await this.look();
	}

	/** Before signing out: ends what is recording and sends. How many pieces are still here. */
	async leave(account: string): Promise<number> {
		if (!this.live) this.use(account);
		if (this.live) await this.stop();
		await this.tried(LEAVE_WAIT_MS);
		const waiting = await this.store.waiting();
		return waiting.reduce((left, one) => left + one.chunks + one.events.length, 0);
	}

	/** Signing out: the account's line and its key go from this browser. */
	async forget(account: string): Promise<void> {
		if (this.live) await this.surrender();
		this.use(account);
		this.sender?.halt();
		this.signedOut = account;
		this.context = null;
		await this.store.clear();
		this.account = this.storage = this.sender = null;
		this.aside.clear();
		this.left = null;
		this.notice = null;
		this.unsent = [];
		this.discarding = [];
		this.waiting = 0;
	}

	/** The inputs the way in shows a level for, before anything is recorded. */
	microphone(deviceId: string | null, mode: 'room' | 'call'): Promise<Input> {
		return this.browser.microphone(deviceId, mode);
	}

	callSound(): Promise<Input> {
		return this.browser.call();
	}

	meter(input: Input, onLevel: (rms: number) => void): () => void {
		return this.browser.level(input, onLevel);
	}

	get api(): Api {
		return this.deps.api;
	}

	/**
	 * A strip is on screen until the function this answers is called. The desk moves it as an
	 * evening starts, so a way in left open goes only when no strip takes its place.
	 */
	shown(): () => void {
		this.strips++;
		return () => {
			this.strips--;
			queueMicrotask(() => {
				if (this.strips === 0) this.cancel();
			});
		};
	}

	/** Opens the way in: how to record, and who agrees. */
	start(): void {
		if (this.available && this.state === 'off') this.state = 'asking';
	}

	cancel(): void {
		if (this.state === 'asking') this.state = 'off';
	}

	/** Everybody agreed: the server starts the recording and the inputs the GM chose are taken. */
	async begin(recordingId: string, mic: Input, call: Input | null): Promise<void> {
		const context = this.context!;
		const holder = crypto.randomUUID();
		await this.deps.api.act(context.world, recordingId, 'start', { holder });
		const now = this.browser.now();
		await this.claim(recordingId, false);
		await this.take(
			{
				recordingId,
				world: context.world,
				sessionEntityId: context.sessionEntityId,
				startedAt: now,
				mode: call ? 'call' : 'room',
				deviceId: mic.deviceId,
				holder,
				captured: {},
				segments: {},
				aliveMs: 0,
				paused: false,
				stopped: false
			},
			mic,
			call
		);
	}

	/** Holds the recording for this tab, and stops here when another takes it. */
	private async claim(recordingId: string, steal: boolean): Promise<void> {
		this.unhold = await this.browser.hold(recordingId, steal, () => {
			if (this.recordingId === recordingId) void this.surrender();
		});
	}

	/** Stops capturing because another tab or device records it now. */
	private async surrender(): Promise<void> {
		if (!this.live) return;
		this.state = 'ending';
		// Written no more: the other tab's record of the recording is the one that stands.
		this.session = null;
		await this.close();
		this.release();
		this.state = 'off';
		this.recordingId = null;
		this.notice = { kind: 'taken' };
	}

	private async take(session: Session, mic: Input, call: Input | null): Promise<void> {
		this.session = session;
		this.recordingId = session.recordingId;
		this.world = session.world;
		this.mode = session.mode;
		this.left = null;
		this.trouble = null;
		this.notice = null;
		this.elapsedMs = this.browser.now() - session.startedAt;
		this.soundAt = this.aliveAt = this.browser.now();
		await this.store.write(session);
		this.state = session.paused ? 'paused' : 'on';
		this.lanes = [];
		this.add(MIC, mic);
		if (call) this.add(CALL, call);
		if (session.paused) for (const lane of this.lanes) lane.input.enable(false);
		else for (const lane of this.lanes) this.open(lane);
		this.browser.guard(true);
		this.stops = [
			this.browser.every(1000, () => this.tick()),
			this.browser.onVisible(() => void this.keepAwake()),
			this.browser.battery((low) => (this.battery = low))
		];
		await this.keepAwake();
		this.tick();
	}

	private async keepAwake(): Promise<void> {
		if (!this.live) return;
		this.unlock?.();
		this.unlock = await this.browser.wakeLock();
		this.awake = this.unlock !== null;
	}

	private add(track: number, input: Input): Lane {
		const lane: Lane = { track, input, run: null, unlevel: null };
		this.lanes = [...this.lanes.filter((one) => one.track !== track), lane];
		input.onEnded(() => void this.gone(lane));
		if (track === MIC) input.onMuted((muted) => void this.muted(lane, muted));
		lane.unlevel = this.browser.level(input, (rms) => this.heard(track, rms));
		return lane;
	}

	/** A new run of the recorder on a lane: its sound starts now. */
	private open(lane: Lane): void {
		const session = this.session!;
		const segment = session.segments[lane.track] ?? 0;
		session.segments[lane.track] = segment + 1;
		const startMs = this.browser.now() - session.startedAt;
		let seq = 0;
		let heardFrom = startMs;
		lane.run = this.browser.record(lane.input, (bytes, at) => {
			const fromMs = heardFrom;
			const toMs = Math.max(fromMs, at - session.startedAt);
			heardFrom = toMs;
			// Heard after an answer stopped the capture: never kept.
			if (session.paused && this.pausedBy === 'consent') return;
			const number = seq++;
			this.aliveAt = this.browser.now();
			void this.write(async () => {
				session.captured[`${lane.track}/${segment}`] = number + 1;
				session.aliveMs = toMs;
				try {
					await this.store.add(session.recordingId, session.world, {
						kind: 'chunk',
						track: lane.track,
						segment,
						seq: number,
						startMs,
						fromMs,
						toMs,
						holder: session.holder,
						bytes
					});
					if (this.session === session) await this.store.write(session);
				} catch {
					// The browser's own storage is full or refused.
					this.state = 'trouble';
					this.trouble = 'storage';
					return;
				}
				await this.count();
				void this.out.kick();
			});
		});
	}

	private async close(lanes = this.lanes): Promise<void> {
		await Promise.all(
			lanes.map(async (lane) => {
				const run = lane.run;
				lane.run = null;
				await run?.stop();
			})
		);
		await this.line;
	}

	/** One thing at a time into the line, in the order it happened. */
	private write(job: () => Promise<void>): Promise<void> {
		this.line = this.line.then(job).catch((error: unknown) => {
			console.error('recording: could not keep', error);
		});
		return this.line;
	}

	private put(action: Action, body: Record<string, unknown>): Promise<void> {
		const session = this.session!;
		// A mark or a note is kept from any device; what changes the recording names its holder.
		const said =
			action === 'mark' || action === 'note' ? body : { ...body, holder: session.holder };
		return this.write(async () => {
			await this.store.add(session.recordingId, session.world, {
				kind: 'event',
				action,
				body: said
			});
			await this.store.write(session);
			void this.out.kick();
		});
	}

	private async count(): Promise<void> {
		if (this.account !== null) this.waiting = await this.store.chunks();
	}

	private at(): number {
		return Math.max(0, this.browser.now() - this.session!.startedAt);
	}

	private heard(track: number, rms: number): void {
		const now = this.browser.now();
		this.aliveAt = now;
		if (this.state === 'paused') return;
		if (track === MIC) this.level = rms;
		else this.callLevel = rms;
		if (rms < SOUND_RMS) return;
		this.soundAt = now;
		if (this.trouble === 'silent') {
			this.trouble = null;
			this.state = 'on';
		}
	}

	private tick(): void {
		if (!this.live) return;
		const now = this.browser.now();
		this.elapsedMs = now - this.session!.startedAt;
		this.quietMs = now - this.soundAt;
		this.browser.title(`${this.state === 'paused' ? '❚❚' : '●'} ${clock(this.elapsedMs)} · `);
		if (this.state === 'paused') return;
		if (now - this.aliveAt > STOPPED_MS) {
			void this.slept(this.aliveAt);
			return;
		}
		if (this.state === 'on' && now - this.soundAt > SILENT_MS) {
			this.state = 'trouble';
			this.trouble = 'silent';
		}
	}

	/** The computer slept or the tab was frozen since `since`: that stretch is a gap. */
	private async slept(since: number): Promise<void> {
		const now = this.browser.now();
		this.aliveAt = this.soundAt = now;
		const from = Math.max(0, since - this.session!.startedAt);
		const minutes = Math.max(1, Math.round((now - since) / 60_000));
		const running = this.lanes.filter((lane) => lane.run);
		await this.close(running);
		await this.put('interrupted', { atMs: from });
		this.notice = { kind: 'slept', minutes };
		if (this.state === 'on' || this.state === 'trouble')
			for (const lane of running) this.open(lane);
	}

	private async muted(lane: Lane, muted: boolean): Promise<void> {
		if (!this.live || this.state === 'paused' || !this.lanes.includes(lane)) return;
		if (muted) {
			if (!lane.run) return;
			const at = this.at();
			this.state = 'trouble';
			this.trouble = 'muted';
			this.level = 0;
			await this.close([lane]);
			// With a call still arriving the recording goes on: one voice less is no gap.
			if (this.lanes.length === 1) await this.put('interrupted', { atMs: at });
		} else if (this.trouble === 'muted') {
			this.trouble = null;
			this.state = 'on';
			this.soundAt = this.aliveAt = this.browser.now();
			this.open(lane);
		}
	}

	/** An input ended by itself: the call stopped being shared, or the microphone is gone. */
	private async gone(lane: Lane): Promise<void> {
		if (!this.live || !this.lanes.includes(lane)) return;
		const at = this.at();
		await this.close([lane]);
		lane.unlevel?.();
		this.lanes = this.lanes.filter((one) => one !== lane);
		if (lane.track === CALL) {
			this.callLevel = 0;
			this.notice = { kind: 'callEnded' };
			return;
		}
		this.level = 0;
		if (this.lanes.length === 0 && this.state !== 'paused') {
			await this.put('interrupted', { atMs: at });
		}
		await this.retry(true);
	}

	/** Takes the default microphone after the chosen one was lost. */
	async retry(lost = false): Promise<void> {
		if (!this.live) return;
		try {
			const input = await this.browser.microphone(null, this.mode);
			const lane = this.add(MIC, input);
			this.session!.deviceId = input.deviceId;
			this.trouble = null;
			this.soundAt = this.aliveAt = this.browser.now();
			if (this.state === 'paused') input.enable(false);
			else {
				this.state = 'on';
				this.open(lane);
			}
			if (lost) this.notice = { kind: 'switched', label: input.label };
		} catch (error) {
			if (this.state !== 'paused') this.state = 'trouble';
			this.trouble =
				error instanceof DOMException && error.name === 'NotAllowedError'
					? 'permission'
					: 'unplugged';
		}
	}

	/** Shares the call's sound again, from the press that asks for it. */
	async shareCall(): Promise<void> {
		if (!this.live) return;
		const lane = this.add(CALL, await this.browser.call());
		this.notice = null;
		if (this.state === 'paused') lane.input.enable(false);
		else this.open(lane);
	}

	async pause(): Promise<void> {
		if (this.state !== 'on' && this.state !== 'trouble') return;
		const at = this.at();
		this.quiet('gm');
		await this.close();
		await this.put('pause', { atMs: at });
	}

	/** Paused on this device at once, before any server answers. */
	private quiet(by: 'gm' | 'consent'): void {
		this.state = 'paused';
		this.pausedBy = by;
		this.session!.paused = true;
		this.level = this.callLevel = 0;
		for (const lane of this.lanes) lane.input.enable(false);
	}

	async resume(): Promise<void> {
		if (this.state !== 'paused') return;
		const at = this.at();
		this.session!.paused = false;
		this.pausedBy = 'gm';
		this.notice = null;
		this.state = this.trouble ? 'trouble' : 'on';
		this.soundAt = this.aliveAt = this.browser.now();
		await this.put('resume', { atMs: at });
		for (const lane of this.lanes) {
			lane.input.enable(true);
			this.open(lane);
		}
	}

	mark(): void {
		if (!this.live) return;
		this.marks++;
		void this.put('mark', { atMs: this.at() });
	}

	note(text: string): void {
		const said = text.trim();
		if (this.live && said) void this.put('note', { atMs: this.at(), text: said });
	}

	async stop(): Promise<void> {
		if (!this.live) return;
		const at = this.at();
		this.state = 'ending';
		await this.close();
		this.release();
		await this.end(this.session!, at);
	}

	/** Puts the end in the line and hands the recording over. */
	private async end(session: Session, atMs: number): Promise<void> {
		session.stopped = true;
		const segments = Object.entries(session.captured).map(([key, chunks]) => {
			const [track, segment] = key.split('/').map(Number);
			return { track, segment, chunks: Math.min(chunks, session.forgone?.[key] ?? chunks) };
		});
		this.session = session;
		await this.put('stop', { atMs, segments });
		await this.tried(END_WAIT_MS);
		this.state = 'off';
		this.recordingId = null;
		this.session = null;
		this.context?.ended(session.recordingId);
	}

	/**
	 * Throws the recording away before it is ended: nothing of its sound is kept. The word for the
	 * server goes in the line, so that with no network it is carried out when there is one.
	 */
	async discard(): Promise<void> {
		const session = this.live ? this.session : this.left;
		if (!session) return;
		const { recordingId, world, holder } = session;
		if (this.live) {
			this.state = 'ending';
			this.session = null;
			await this.close();
			this.release();
		}
		this.left = null;
		this.recordingId = null;
		await this.store.drop(recordingId);
		await this.store.add(recordingId, world, {
			kind: 'event',
			action: 'discard',
			body: { holder }
		});
		this.waiting = 0;
		this.state = 'off';
		await this.tried(END_WAIT_MS);
		await this.look();
	}

	private release(): void {
		for (const stop of this.stops) stop();
		this.stops = [];
		for (const lane of this.lanes) {
			lane.unlevel?.();
			lane.input.stop();
		}
		this.lanes = [];
		this.unlock?.();
		this.unlock = null;
		this.unhold?.();
		this.unhold = null;
		this.level = this.callLevel = 0;
		this.trouble = null;
		this.notice = null;
		this.browser.title(null);
		this.browser.guard(false);
	}

	/**
	 * Takes up a recording that is open on the server: the one this device left, or, with no
	 * inputs of its own yet, one another tab or device is making, which stops. Called from a
	 * press, since a call's sound is only shared from one.
	 */
	async takeUp(from: Session | Status): Promise<void> {
		const context = this.context!;
		const mode = 'recordingId' in from ? from.mode : 'room';
		const deviceId = 'recordingId' in from ? from.deviceId : null;
		const id = 'recordingId' in from ? from.recordingId : from.id;
		// The inputs first: a refused microphone leaves the other one recording.
		const mic = await this.browser
			.microphone(deviceId, mode)
			.catch(() => this.browser.microphone(null, mode));
		const call = mode === 'call' ? await this.browser.call().catch(() => null) : null;
		const holder = crypto.randomUUID();
		let taken: Taken;
		let status: Status;
		try {
			taken = await this.deps.api.act<Taken>(context.world, id, 'take', { holder });
			status = await this.deps.api.status(context.world, id);
		} catch (error) {
			mic.stop();
			call?.stop();
			throw error;
		}
		await this.claim(id, true);
		const session: Session = {
			...('recordingId' in from
				? from
				: {
						recordingId: id,
						world: context.world,
						sessionEntityId: from.sessionEntityId,
						mode,
						deviceId,
						captured: {},
						segments: {},
						aliveMs: 0,
						stopped: false
					}),
			holder,
			// On this browser's clock, from how long the server says it has been on.
			startedAt: this.browser.now() - taken.elapsedMs,
			paused: taken.state === 'paused'
		};
		session.segments = { ...session.segments };
		session.captured = { ...session.captured };
		// Segments of its own, and never a number the server already holds.
		for (const track of [MIC, CALL]) {
			session.segments[track] = Math.max(session.segments[track] ?? 0, taken.segmentBase);
		}
		for (const { track, segment, chunks } of status.received) {
			session.segments[track] = Math.max(session.segments[track] ?? 0, segment + 1);
			const key = `${track}/${segment}`;
			session.captured[key] = Math.max(session.captured[key] ?? 0, chunks);
		}
		const gap = Math.max(session.aliveMs, taken.lastSignMs);
		await this.take(session, mic, call);
		// What passed with nothing recording is a gap.
		if (!session.paused) await this.put('interrupted', { atMs: gap });
		if (mode === 'call' && !call) this.notice = { kind: 'callEnded' };
	}

	/** Ends a recording left open, without recording more. */
	async finishLeft(): Promise<void> {
		const session = this.left;
		if (!session) return;
		this.left = null;
		this.state = 'ending';
		await this.end(session, session.aliveMs);
	}

	private sent(store: Store, queued: Queued, reply: Reply): void {
		const { item, recordingId } = queued;
		this.stuck = null;
		this.aside.delete(recordingId);
		void this.count();
		if (item.kind === 'event') {
			if (item.action === 'stop') void store.forget(recordingId);
			return;
		}
		// Somebody answered the consent question: the server paused, and so does the device.
		if (recordingId === this.session?.recordingId && reply.state === 'paused') this.answered();
	}

	private answered(): void {
		if (this.state !== 'on' && this.state !== 'trouble') return;
		this.quiet('consent');
		this.notice = { kind: 'consent' };
		void this.close();
	}

	private refused(queued: Queued, why: Lost): void {
		void this.count();
		const { item, recordingId } = queued;
		if (recordingId !== this.session?.recordingId || !this.live) return;
		if (why === 'taken') return void this.surrender();
		// A resume the server would not take: somebody's yes is missing.
		if (item.kind === 'event' && item.action === 'resume') {
			this.state = 'on';
			return this.answered();
		}
		if (why === 'consent') return this.answered();
		if (why === 'closed') {
			this.state = 'ending';
			this.session = null;
			void this.close().then(() => {
				this.release();
				this.state = 'off';
				this.recordingId = null;
				this.notice = { kind: 'closed' };
			});
		}
	}
}

/** Hours, minutes and seconds as a clock shows them. */
export function clock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const hours = Math.floor(total / 3600);
	const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
	const seconds = String(total % 60).padStart(2, '0');
	return hours ? `${hours}:${minutes}:${seconds}` : `${Number(minutes)}:${seconds}`;
}

export const recorder = new Recorder({
	platform: browserPlatform,
	api: httpApi,
	store: (account) => new BrowserStore(account),
	// One tab sends at a time, so two open tabs cannot reorder the line.
	exclusive: async (account, work) => {
		if (!navigator.locks) return work();
		await navigator.locks.request(`canonry-recording:${account}`, work);
	}
});
