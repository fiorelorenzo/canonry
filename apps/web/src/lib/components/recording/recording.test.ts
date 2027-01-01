/** LOR-2284: the recorder with no browser: what it captures, what it calls a gap, what a pause, a
 * refusal and a reload leave. */
import { describe, expect, it } from 'vitest';
import type { Api, RecordingList, Status } from './api.ts';
import type { Input, Platform } from './capture.ts';
import { MemoryOutbox, type Item, type Queued, type Reply } from './outbox.ts';
import { Recorder, SILENT_MS } from './recording.svelte.ts';
import type { Session, SessionStore } from './storage.ts';

class Sessions extends MemoryOutbox implements SessionStore {
	sessions = new Map<string, Session>();
	read(world: string) {
		return Promise.resolve(
			[...this.sessions.values()].findLast((one) => one.world === world) ?? null
		);
	}
	write(session: Session) {
		this.sessions.set(session.recordingId, structuredClone(session));
		return Promise.resolve();
	}
	async drop(recordingId: string) {
		await super.drop(recordingId);
		await this.forget(recordingId);
	}
	forget(recordingId: string) {
		this.sessions.delete(recordingId);
		return Promise.resolve();
	}
	async clear() {
		for (const one of await this.waiting()) await this.drop(one.recordingId);
		this.sessions.clear();
	}
}

interface FakeInput extends Input {
	end(): void;
	mute(on: boolean): void;
	enabled: boolean;
}

/** The locks of one browser, which its tabs share. */
type Locks = Map<string, () => void>;

/** A browser on a clock the test moves. */
function browser(locks: Locks = new Map()) {
	let now = 1_000_000;
	let refuse: string | null = null;
	const timers: { ms: number; next: number; work: () => void }[] = [];
	const runs: { input: FakeInput; piece: (() => void) | null }[] = [];
	const levels = new Map<FakeInput, (rms: number) => void>();
	const inputs: FakeInput[] = [];
	const made = (label: string): FakeInput => {
		let ended = () => {};
		let muted: (on: boolean) => void = () => {};
		const input: FakeInput = {
			label,
			deviceId: label,
			enabled: true,
			onEnded: (handler) => (ended = handler),
			onMuted: (handler) => (muted = handler),
			enable: (on) => (input.enabled = on),
			stop: () => {},
			end: () => ended(),
			mute: (on) => muted(on)
		};
		inputs.push(input);
		return input;
	};
	const platform: Platform = {
		now: () => now,
		every(ms, work) {
			const timer = { ms, next: now + ms, work };
			timers.push(timer);
			return () => timers.splice(timers.indexOf(timer), 1);
		},
		microphone: () => {
			if (refuse) return Promise.reject(new DOMException('no', refuse));
			return Promise.resolve(made(`mic ${inputs.length + 1}`));
		},
		call: () => Promise.resolve(made('call')),
		record(input, onPiece) {
			const run: { input: FakeInput; piece: (() => void) | null } = {
				input: input as FakeInput,
				piece: () => onPiece(new Uint8Array([1]).buffer, now)
			};
			runs.push(run);
			return {
				stop: () => {
					// The last piece comes out as the run ends.
					run.piece?.();
					run.piece = null;
					return Promise.resolve();
				}
			};
		},
		level(input, onLevel) {
			levels.set(input as FakeInput, onLevel);
			return () => levels.delete(input as FakeInput);
		},
		hold(id, steal, lost) {
			const held = locks.get(id);
			if (held && !steal) return Promise.resolve(null);
			held?.();
			locks.set(id, lost);
			return Promise.resolve(() => {
				if (locks.get(id) === lost) locks.delete(id);
			});
		},
		held: (id) => Promise.resolve(locks.has(id)),
		wakeLock: () => Promise.resolve(() => {}),
		onVisible: () => () => {},
		onOnline: () => () => {},
		battery: () => () => {},
		title: () => {},
		guard: () => {}
	};
	return {
		platform,
		inputs,
		refuseMicrophone: (name: string | null) => (refuse = name),
		/** The clock moves a second at a time; sound arrives unless `sound` is 0. */
		async pass(seconds: number, sound = 0.2) {
			for (let i = 0; i < seconds; i++) {
				now += 1000;
				for (const level of levels.values()) level(sound);
				if (i % 5 === 4) for (const run of runs) run.piece?.();
				for (const timer of [...timers]) {
					if (timer.next <= now) {
						timer.next = now + timer.ms;
						timer.work();
					}
				}
				await settle();
			}
		},
		/** The computer sleeps: the clock jumps and nothing runs meanwhile. */
		async sleep(seconds: number) {
			now += seconds * 1000;
			for (const timer of [...timers]) {
				timer.next = now + timer.ms;
				timer.work();
			}
			await settle();
		}
	};
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const LIST: RecordingList = { recordings: [], prices: { transcribe: 30, recap: 15 }, aiOn: true };

/** A server that takes everything, until told not to. */
function server() {
	const arrived: (Item & { recordingId: string })[] = [];
	let down = false;
	let reply: (queued: Queued) => Reply = () => ({ status: 200, state: 'recording' });
	let list: RecordingList | null = LIST;
	let status: Partial<Status> = { state: 'recording', received: [], events: [] };
	const acts: string[] = [];
	const accounts = new Set<string>();
	const api: Api = {
		list: () => Promise.resolve(list),
		create: () => Promise.resolve({ id: 'r1', consentPath: '/c/x' }),
		status: () =>
			down ? Promise.reject(new TypeError('network')) : Promise.resolve(status as Status),
		act: (_world, _id, action) => {
			if (down) return Promise.reject(new TypeError('network'));
			acts.push(action);
			const taken = {
				state: status.state,
				elapsedMs: 20_000,
				lastSignMs: 12_000,
				segmentBase: 1000
			};
			return Promise.resolve((action === 'take' ? taken : undefined) as never);
		},
		send: (queued, account) => {
			if (down) return Promise.reject(new TypeError('network'));
			accounts.add(account);
			const answer = reply(queued);
			if (answer.status < 300) {
				arrived.push({ ...queued.item, recordingId: queued.recordingId });
			}
			return Promise.resolve(answer);
		}
	};
	return {
		api,
		arrived,
		acts,
		accounts,
		network: (up: boolean) => (down = !up),
		answers: (next: typeof reply) => (reply = next),
		lists: (next: RecordingList | null) => (list = next),
		has: (next: Partial<Status>) => (status = next),
		/** What arrived, in words. */
		said: () =>
			arrived.map((one) =>
				one.kind === 'event' ? one.action : `${one.track}/${one.segment}/${one.seq}`
			)
	};
}

async function recording(existing?: {
	store: Sessions;
	api: ReturnType<typeof server>;
	account?: string;
	locks?: Locks;
}) {
	const web = browser(existing?.locks);
	const remote = existing?.api ?? server();
	const store = existing?.store ?? new Sessions();
	const ended: string[] = [];
	const recorder = new Recorder({
		platform: () => web.platform,
		api: remote.api,
		store: () => store
	});
	const account = existing?.account ?? 'gm';
	await recorder.attach({
		world: 'w',
		account,
		sessionEntityId: null,
		ended: (id) => ended.push(id)
	});
	const begin = async () => {
		recorder.start();
		await recorder.begin('r1', await web.platform.microphone(null, 'room'), null);
		await settle();
	};
	return { web, remote, store, recorder, ended, begin };
}

describe('the recorder', () => {
	it('shows nothing where recording is off, and does not start', async () => {
		const remote = server();
		remote.lists(null);
		const t = await recording({ store: new Sessions(), api: remote });
		t.recorder.start();
		expect(t.recorder.available).toBe(false);
		expect(t.recorder.state).toBe('off');
	});

	it('sends the pieces in order and says how many the server should have', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(12);
		await t.recorder.stop();
		await settle();
		expect(t.remote.acts).toEqual(['start']);
		expect(t.remote.said()).toEqual(['0/0/0', '0/0/1', '0/0/2', 'stop']);
		const stop = t.remote.arrived.at(-1) as Extract<Item, { kind: 'event' }>;
		expect(stop.body.segments).toEqual([{ track: 0, segment: 0, chunks: 3 }]);
		expect(t.ended).toEqual(['r1']);
		expect(t.store.sessions.size).toBe(0);
	});

	it('keeps an evening whole through a lost network', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(5);
		t.remote.network(false);
		await t.web.pass(60);
		expect(t.recorder.stuck).toBe('network');
		expect(t.recorder.waiting).toBeGreaterThanOrEqual(12);
		t.remote.network(true);
		await t.recorder.stop();
		await settle();
		const pieces = t.remote.said().slice(0, -1);
		expect(pieces).toEqual(Array.from({ length: pieces.length }, (_, i) => `0/0/${i}`));
		expect(pieces).toHaveLength(14);
		expect(t.recorder.waiting).toBe(0);
	});

	it('records nothing while paused, and starts a new run after', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(5);
		await t.recorder.pause();
		expect(t.recorder.state).toBe('paused');
		expect(t.web.inputs[0]!.enabled).toBe(false);
		await t.web.pass(60);
		await t.recorder.resume();
		await t.web.pass(5);
		await settle();
		expect(t.remote.said()).toEqual(['0/0/0', '0/0/1', 'pause', 'resume', '0/1/0']);
		const after = t.remote.arrived.at(-1) as Extract<Item, { kind: 'chunk' }>;
		expect(after.startMs).toBe(65_000);
		expect(t.recorder.state).toBe('on');
	});

	it('pauses when the server says somebody’s answer paused it, and when a resume is refused', async () => {
		const t = await recording();
		await t.begin();
		t.remote.answers(() => ({ status: 200, state: 'paused' }));
		await t.web.pass(5);
		await settle();
		expect(t.recorder.state).toBe('paused');
		expect(t.recorder.notice).toEqual({ kind: 'consent' });
		t.remote.answers((queued) =>
			queued.item.kind === 'event'
				? { status: 409, code: 'consent' }
				: { status: 409, code: 'paused' }
		);
		await t.recorder.resume();
		await settle();
		await settle();
		expect(t.recorder.state).toBe('paused');
		expect(t.recorder.pausedBy).toBe('consent');
	});

	it('says so when no sound arrives for thirty seconds, and stops saying it when it does', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(SILENT_MS / 1000 + 2, 0);
		expect(t.recorder.state).toBe('trouble');
		expect(t.recorder.trouble).toBe('silent');
		await t.web.pass(1);
		expect(t.recorder.state).toBe('on');
		expect(t.recorder.trouble).toBeNull();
	});

	it('writes a sleep as a gap and goes on in a new run', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(10);
		await t.web.sleep(600);
		await t.web.pass(5);
		await settle();
		const said = t.remote.said();
		const gap = said.indexOf('interrupted');
		expect(gap).toBeGreaterThan(0);
		expect(said.slice(gap + 1).every((one) => one.startsWith('0/1/'))).toBe(true);
		const event = t.remote.arrived[gap] as Extract<Item, { kind: 'event' }>;
		expect(event.body.atMs).toBe(10_000);
		expect(t.recorder.notice).toEqual({ kind: 'slept', minutes: 10 });
	});

	it('takes another microphone when the one in use is unplugged, and says which', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(5);
		t.web.inputs[0]!.end();
		await settle();
		await settle();
		await t.web.pass(5);
		expect(t.recorder.state).toBe('on');
		expect(t.recorder.notice).toMatchObject({ kind: 'switched' });
		expect(t.remote.said()).toContain('interrupted');
		expect(t.remote.said()).toContain('0/1/0');
	});

	it('waits for the GM when the permission is taken back', async () => {
		const t = await recording();
		await t.begin();
		t.web.refuseMicrophone('NotAllowedError');
		t.web.inputs[0]!.end();
		await settle();
		await settle();
		expect(t.recorder.trouble).toBe('permission');
		t.web.refuseMicrophone(null);
		await t.recorder.retry();
		expect(t.recorder.state).toBe('on');
	});

	it('goes on after a reload where it was, with the gap written and no number used twice', async () => {
		const first = await recording();
		await first.begin();
		await first.web.pass(12);
		// The tab is gone here: nothing is stopped and nothing more is kept.
		const remote = first.remote;
		remote.lists({
			...LIST,
			recordings: [
				{ id: 'r1', sessionEntityId: null, source: 'live', state: 'recording', createdAt: '' }
			]
		});
		remote.has({ state: 'recording', received: [{ track: 0, segment: 0, chunks: 2 }], events: [] });
		const second = await recording({ store: first.store, api: remote });
		expect(second.recorder.left?.recordingId).toBe('r1');
		await second.recorder.takeUp(second.recorder.left!);
		await second.web.pass(5);
		await second.recorder.stop();
		await settle();
		const said = remote.said();
		expect(said).toEqual(['0/0/0', '0/0/1', 'interrupted', '0/1000/0', '0/1000/1', 'stop']);
		const stop = remote.arrived.at(-1) as Extract<Item, { kind: 'event' }>;
		expect(stop.body.segments).toEqual([
			{ track: 0, segment: 0, chunks: 2 },
			{ track: 0, segment: 1000, chunks: 2 }
		]);
	});

	it('ends what a reload left without recording more', async () => {
		const first = await recording();
		await first.begin();
		await first.web.pass(12);
		first.remote.lists({
			...LIST,
			recordings: [
				{ id: 'r1', sessionEntityId: null, source: 'live', state: 'interrupted', createdAt: '' }
			]
		});
		const second = await recording({ store: first.store, api: first.remote });
		await second.recorder.finishLeft();
		await settle();
		expect(first.remote.said().at(-1)).toBe('stop');
		expect(second.ended).toEqual(['r1']);
		expect(first.store.sessions.size).toBe(0);
	});

	it('keeps marks and notes at their moment', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(3);
		t.recorder.mark();
		t.recorder.note('  Sennah hesitated. ');
		await settle();
		expect(t.remote.arrived.map((one) => (one.kind === 'event' ? one.body : null))).toEqual([
			{ atMs: 3000 },
			{ atMs: 3000, text: 'Sennah hesitated.' }
		]);
	});
});

describe('what a recording may not do (LOR-2284)', () => {
	const live = (remote: ReturnType<typeof server>) =>
		remote.lists({
			...LIST,
			recordings: [
				{ id: 'r1', sessionEntityId: null, source: 'live', state: 'recording', createdAt: '' }
			]
		});

	it('keeps the way in open when the desk moves the strip, and closes it with the desk', async () => {
		const t = await recording();
		const first = t.recorder.shown();
		t.recorder.start();
		first();
		const second = t.recorder.shown();
		await settle();
		expect(t.recorder.state).toBe('asking');
		second();
		await settle();
		expect(t.recorder.state).toBe('off');
	});

	it('uploads nothing said after a no, coming back from offline', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(5);
		t.remote.network(false);
		await t.web.pass(60);
		t.remote.has({
			state: 'paused',
			events: [{ kind: 'pause', atMs: 16_500, endMs: null, text: 'consent' }]
		});
		t.remote.answers(() => ({ status: 200, state: 'paused' }));
		t.remote.network(true);
		await t.web.pass(10);
		await settle();
		expect(t.remote.said()).toEqual(['0/0/0', '0/0/1', '0/0/2']);
		expect(await t.store.chunks()).toBe(0);
		expect(t.recorder.state).toBe('paused');
		expect(t.recorder.pausedBy).toBe('consent');
		// The end asks the server for nothing that was never sent.
		await t.recorder.stop();
		await settle();
		const stop = t.remote.arrived.at(-1) as Extract<Item, { kind: 'event' }>;
		expect(stop.body.segments).toEqual([{ track: 0, segment: 0, chunks: 3 }]);
	});

	it('asks for nothing it deleted, also when the evening ended with no network', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(5);
		t.remote.network(false);
		await t.web.pass(30);
		await t.recorder.stop();
		t.remote.has({
			state: 'paused',
			events: [{ kind: 'pause', atMs: 16_500, endMs: null, text: 'consent' }]
		});
		t.remote.network(true);
		const again = await recording({ store: t.store, api: t.remote });
		await settle();
		await settle();
		expect(again.recorder.state).toBe('off');
		expect(t.remote.said()).toEqual(['0/0/0', '0/0/1', '0/0/2', 'stop']);
		const stop = t.remote.arrived.at(-1) as Extract<Item, { kind: 'event' }>;
		expect(stop.body.segments).toEqual([{ track: 0, segment: 0, chunks: 3 }]);
	});

	it('remembers a discard pressed with no network, and carries it out', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(5);
		t.remote.network(false);
		await t.web.pass(20);
		await t.recorder.discard();
		expect(t.recorder.state).toBe('off');
		expect(await t.store.chunks()).toBe(0);
		// The tab is closed and opened again, with the network back.
		t.remote.network(true);
		live(t.remote);
		const again = await recording({ store: t.store, api: t.remote });
		await settle();
		await settle();
		expect(t.remote.said()).toEqual(['0/0/0', 'discard']);
		expect(again.recorder.left).toBeNull();
	});

	it('is held by one tab: taking it over in another stops the first', async () => {
		const locks: Locks = new Map();
		const first = await recording({ store: new Sessions(), api: server(), locks });
		await first.begin();
		await first.web.pass(12);
		live(first.remote);
		first.remote.has({ state: 'recording', received: [], events: [] });
		const second = await recording({ store: first.store, api: first.remote, locks });
		expect(second.recorder.otherTab).toBe(true);
		await second.recorder.takeUp(second.recorder.left!);
		await settle();
		await settle();
		expect(first.recorder.state).toBe('off');
		expect(first.recorder.notice).toEqual({ kind: 'taken' });
		expect(second.recorder.state).toBe('on');
	});

	it('stops when the server says another device holds it', async () => {
		const t = await recording();
		await t.begin();
		t.remote.answers(() => ({ status: 409, code: 'taken' }));
		await t.web.pass(5);
		await settle();
		await settle();
		expect(t.recorder.state).toBe('off');
		expect(t.recorder.notice).toEqual({ kind: 'taken' });
		expect(await t.store.chunks()).toBe(0);
	});

	it('sends under the account that captured it, and shows another account nothing', async () => {
		const stores = new Map<string, Sessions>();
		const remote = server();
		const of = (account: string) =>
			stores.get(account) ?? stores.set(account, new Sessions()).get(account)!;
		const web = browser();
		const recorder = new Recorder({ platform: () => web.platform, api: remote.api, store: of });
		const attach = (account: string) =>
			recorder.attach({ world: 'w', account, sessionEntityId: null, ended: () => {} });
		await attach('anna');
		recorder.start();
		remote.network(false);
		await of('anna').add('r0', 'w', { kind: 'event', action: 'mark', body: {} });
		remote.network(true);
		recorder.cancel();
		remote.network(false);
		await attach('anna');
		remote.network(true);
		await attach('bruno');
		await settle();
		expect([...remote.accounts]).not.toContain('bruno');
		expect(recorder.unsent).toEqual([]);
	});

	it('ends, sends and clears everything when its account signs out', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(12);
		await expect(t.recorder.leave('gm')).resolves.toBe(0);
		expect(t.recorder.state).toBe('off');
		expect(t.remote.said().at(-1)).toBe('stop');
	});

	it('ends on the server an evening whose unsent sound the GM deleted', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(5);
		t.remote.network(false);
		await t.web.pass(10);
		await t.recorder.stop();
		await t.recorder.deleteUnsent('r1');
		t.remote.network(true);
		await t.recorder.sendAgain();
		expect(t.remote.said()).toEqual(['0/0/0', 'stop']);
		const stop = t.remote.arrived.at(-1) as Extract<Item, { kind: 'event' }>;
		expect(stop.body.segments).toEqual([{ track: 0, segment: 0, chunks: 1 }]);
	});

	it('opens nothing again for an account that signed out', async () => {
		const opened: string[] = [];
		const web = browser();
		const recorder = new Recorder({
			platform: () => web.platform,
			api: server().api,
			store: (account) => {
				opened.push(account);
				return new Sessions();
			}
		});
		const attach = () =>
			recorder.attach({ world: 'w', account: 'gm', sessionEntityId: null, ended: () => {} });
		await attach();
		// The desk reads the list again while the sign out goes on.
		const late = attach();
		await recorder.forget('gm');
		await Promise.all([late, attach()]);
		await settle();
		expect(opened).toEqual(['gm']);
	});

	it('says what is still unsent when it cannot leave, and deletes it if told to', async () => {
		const t = await recording();
		await t.begin();
		await t.web.pass(5);
		t.remote.network(false);
		await t.web.pass(10);
		await expect(t.recorder.leave('gm')).resolves.toBeGreaterThan(0);
		await t.recorder.forget('gm');
		expect(await t.store.waiting()).toEqual([]);
		expect(t.store.sessions.size).toBe(0);
	});
});
