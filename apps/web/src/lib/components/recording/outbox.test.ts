/** LOR-2284: nothing of the line is lost or leaves out of order. */
import { describe, expect, it } from 'vitest';
import { MemoryOutbox, Sender, type Cut, type Item, type Queued, type Reply } from './outbox.ts';

const chunk = (seq: number): Extract<Item, { kind: 'chunk' }> => ({
	kind: 'chunk',
	track: 0,
	segment: 0,
	seq,
	startMs: 0,
	bytes: new ArrayBuffer(1)
});
const name = ({ item }: Queued) => (item.kind === 'chunk' ? `sound ${item.seq}` : item.action);
/** A chunk holding the five seconds from `seq * 5`. */
const timed = (seq: number): Item => ({
	...chunk(seq),
	fromMs: seq * 5000,
	toMs: (seq + 1) * 5000
});

/** A sender over a server that answers as `answer` says, with no real waiting. */
function setup(
	answer: (queued: Queued, tries: number) => Reply | 'down',
	gate?: (queued: Queued) => Promise<Cut[]>
) {
	const store = new MemoryOutbox();
	const arrived: string[] = [];
	const lost: string[] = [];
	const stuck: string[] = [];
	const aside: string[] = [];
	let tries = 0;
	const sender = new Sender(
		store,
		async (queued) => {
			const reply = answer(queued, tries++);
			if (reply === 'down') throw new TypeError('network');
			if (reply.status < 300) arrived.push(name(queued));
			return reply;
		},
		{
			sent: () => {},
			lost: (queued, why) => lost.push(`${name(queued)} ${why}`),
			stuck: (why) => stuck.push(why),
			aside: (recordingId, why) => aside.push(`${recordingId} ${why}`),
			idle: () => {},
			...(gate ? { gate } : {})
		},
		() => Promise.resolve()
	);
	const add = (...items: Item[]) =>
		Promise.all(items.map((item) => store.add('one', 'world', item)));
	return { store, sender, arrived, lost, stuck, aside, add };
}

describe('the line to the server', () => {
	it('keeps everything through a network that is gone, and sends it in order', async () => {
		const t = setup((_, tries) => (tries < 6 ? 'down' : { status: 200 }));
		await t.add(chunk(0), { kind: 'event', action: 'pause', body: {} }, chunk(1), {
			kind: 'event',
			action: 'stop',
			body: {}
		});
		await t.sender.kick();
		expect(t.arrived).toEqual(['sound 0', 'pause', 'sound 1', 'stop']);
		expect(t.stuck).toContain('network');
		expect(await t.store.first()).toBeNull();
	});

	it('keeps the sound while the server does not know this browser', async () => {
		let known = false;
		const t = setup(() => (known ? { status: 200 } : { status: 404 }));
		await t.add(chunk(0), chunk(1));
		await t.sender.kick();
		expect(t.arrived).toEqual([]);
		expect(await t.store.chunks()).toBe(2);
		expect(t.stuck).toContain('signedOut');
		known = true;
		await t.sender.kick();
		expect(t.arrived).toEqual(['sound 0', 'sound 1']);
		expect(t.lost).toEqual([]);
	});

	it.each([
		['no access', { status: 404 }, 'signedOut'],
		['another account', { status: 403 }, 'signedOut'],
		['the AI off', { status: 403, code: 'aiOff' }, 'aiOff'],
		['no room', { status: 413, code: 'tooLarge' }, 'full'],
		['a damaged piece', { status: 400, code: 'invalid' }, 'damaged'],
		['a server that fails on it', { status: 500 }, 'server']
	])('sets one recording aside for %s and sends the next', async (_, refusal, why) => {
		const t = setup((queued) => (queued.recordingId === 'old' ? refusal : { status: 200 }));
		await t.store.add('old', 'world', chunk(0));
		await t.add(chunk(1));
		await t.sender.kick();
		expect(t.arrived).toEqual(['sound 1']);
		expect(t.aside).toEqual([`old ${why}`]);
		expect(await t.store.chunks()).toBe(1);
	});

	it('asks after a lost network what may not be kept, and deletes it unsent', async () => {
		const cuts: Cut[] = [];
		const t = setup(
			(_, tries) => {
				if (tries > 0) return { status: 200 };
				// Somebody says no while the device is out of reach.
				cuts.push({ atMs: 9000, endMs: null });
				return 'down';
			},
			() => Promise.resolve([...cuts])
		);
		await t.add(timed(0), timed(1), timed(2), timed(3));
		await t.sender.kick();
		expect(t.arrived).toEqual(['sound 0']);
		expect(await t.store.chunks()).toBe(0);
	});

	it('lets go of what was captured during a pause or after a no, and goes on', async () => {
		const t = setup((queued) =>
			name(queued) === 'sound 0' ? { status: 409, code: 'paused' } : { status: 200 }
		);
		await t.add(chunk(0), chunk(1));
		await t.sender.kick();
		expect(t.arrived).toEqual(['sound 1']);
		expect(t.lost).toEqual(['sound 0 paused']);
	});

	it('drops what was waiting for a recording that was deleted', async () => {
		const t = setup(() => ({ status: 404, code: 'notFound' }));
		await t.add(chunk(0), chunk(1));
		await t.sender.kick();
		expect(await t.store.chunks()).toBe(0);
		expect(t.arrived).toEqual([]);
	});

	it('sends what was added while it was already sending', async () => {
		let more: Promise<unknown> | null = null;
		const t = setup(() => {
			more ??= t.add(chunk(1)).then(() => t.sender.kick());
			return { status: 200 };
		});
		await t.add(chunk(0));
		await t.sender.kick();
		await more;
		expect(t.arrived).toEqual(['sound 0', 'sound 1']);
	});
});
