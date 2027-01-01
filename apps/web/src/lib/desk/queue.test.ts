/**
 * LOR-2283: nothing done is lost by closing, reloading or losing the network, and it is sent in
 * order, each once.
 */
import { describe, expect, it } from 'vitest';
import type { Action } from './evening.ts';
import { DeskQueue, type Sent } from './queue.ts';

const action = (id: string): Action => ({
	id,
	evening: 'e',
	at: '2027-01-01T20:00:00.000Z',
	kind: 'mark',
	label: id
});

function device() {
	const kept = new Map<string, string>();
	const store = {
		get length() {
			return kept.size;
		},
		key: (i: number) => [...kept.keys()][i] ?? null,
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key)
	};
	const server: string[] = [];
	let network = false;
	let refuse = '';
	let fail = '';
	const send = async (one: Action): Promise<Sent> => {
		if (!network) return { ok: false, offline: true };
		if (one.id === fail) return { ok: false, offline: true, answered: '500' };
		if (one.id === refuse) return { ok: false, offline: false, message: 'Moved.' };
		server.push(one.id);
		return { ok: true, actions: [one] };
	};
	const open = () => {
		const queue = new DeskQueue({
			userId: 'gm',
			universeSlug: 'w',
			send,
			changed: () => {},
			storage: () => store
		});
		return { queue, waiting: queue.restore() };
	};
	return {
		open,
		server,
		kept,
		online: (value: boolean) => (network = value),
		refuse: (id: string) => (refuse = id),
		fail: (id: string) => (fail = id)
	};
}

describe('what waits to be sent', () => {
	it('survives a reload without a network and is sent in order, each once', async () => {
		const pc = device();
		const { queue } = pc.open();
		await queue.add(action('one'));
		await queue.add(action('two'));
		expect(pc.server).toEqual([]);

		const reloaded = pc.open();
		expect(reloaded.waiting.map((one) => one.action.id)).toEqual(['one', 'two']);
		pc.online(true);
		await Promise.all([reloaded.queue.flush(), reloaded.queue.flush()]);
		await reloaded.queue.flush();

		expect(pc.server).toEqual(['one', 'two']);
		expect(pc.kept.size).toBe(0);
	});

	it('keeps a refused one with why, and goes on with the rest', async () => {
		const pc = device();
		pc.online(true);
		pc.refuse('one');
		const { queue } = pc.open();
		await queue.add(action('one'));
		await queue.add(action('two'));

		expect(pc.server).toEqual(['two']);
		expect(pc.open().waiting).toMatchObject([{ action: { id: 'one' }, refused: 'Moved.' }]);

		pc.refuse('');
		await queue.retry();
		expect(pc.server).toEqual(['two', 'one']);
	});

	it('is one queue for two tabs: neither erases the other, and each is sent once', async () => {
		const pc = device();
		const first = pc.open().queue;
		const second = pc.open().queue;
		await first.add(action('one'));
		await second.add(action('two'));
		await first.add(action('three'));
		// The first tab is closed; the second sends what both did.
		pc.online(true);
		await second.flush();

		expect(pc.server).toEqual(['one', 'two', 'three']);
		expect(pc.open().waiting).toEqual([]);
	});

	it('shows one the server keeps failing on, and lets the rest through', async () => {
		const pc = device();
		pc.online(true);
		pc.fail('one');
		const { queue } = pc.open();
		await queue.add(action('one'));
		await queue.add(action('two'));
		for (let i = 0; i < 5; i++) await queue.flush();

		expect(pc.server).toEqual(['two']);
		expect(pc.open().waiting).toMatchObject([{ action: { id: 'one' }, refused: '500' }]);
	});
});
