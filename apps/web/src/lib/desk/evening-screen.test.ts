/** LOR-2283: what waits for the network, what a table draws and what sign-out removes. */
import { describe, expect, it } from 'vitest';
import { rollTable } from './dice.ts';
import { onScreen, reduce, type Action, type Deed } from './evening.ts';
import { takeOldNote } from './old-note.ts';
import { forgetDesk } from './queue.ts';

const act = (id: string, deed: Deed): Action =>
	({ ...deed, id, evening: 'e', at: '2027-01-01T20:00:00.000Z' }) as Action;

const reveal = act('r', {
	kind: 'reveal',
	entityId: 'x',
	name: 'X',
	sentence: null,
	token: 't'
});

describe('what waits for the network', () => {
	it('looks taken back only once it is', () => {
		const undo = act('u', { kind: 'undo', of: 'r' });
		expect(reduce(onScreen([reveal], [undo])).reveals).toHaveLength(1);
		expect(
			reduce(onScreen([reveal], [act('h', { kind: 'hide', entityId: 'x' })])).reveals
		).toHaveLength(1);
		expect(reduce(onScreen([reveal, undo], [])).reveals).toHaveLength(0);
	});

	it('still applies at once what only the GM sees', () => {
		const note = act('n', { kind: 'note', text: 'a', aboutId: null });
		expect(reduce(onScreen([], [note, act('u', { kind: 'undo', of: 'n' })])).notes).toEqual([]);
	});

	it('is one fighter under a short and a full name', () => {
		const turns = reduce([
			act('a', { kind: 'turns', order: [{ name: 'Iselde Wrenn', score: 12 }] }),
			act('b', { kind: 'turns', order: [{ name: 'Iselde', score: 15 }] })
		]).turns!;
		expect(turns.order).toEqual([{ name: 'Iselde Wrenn', score: 15 }]);
	});
});

describe('a table with a gap', () => {
	it('never draws a face no row answers to', () => {
		const table = {
			pageId: 'p',
			title: 't',
			rows: [
				{ from: 2, to: 3, text: 'a' },
				{ from: 6, to: 6, text: 'b' }
			]
		};
		const drawn = [0, 0.34, 0.67, 0.99].map((at) => rollTable(table, () => at).face);
		expect(drawn).toEqual([2, 3, 6, 6]);
	});
});

function storage(keys: Record<string, string>) {
	const kept = new Map(Object.entries(keys));
	return {
		kept,
		get length() {
			return kept.size;
		},
		key: (i: number) => [...kept.keys()][i] ?? null,
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key)
	};
}

describe('what this browser keeps', () => {
	it('goes at sign-out, for that account alone', () => {
		const store = storage({
			'canonry:desk:gm:w:q:1': '{}',
			'canonry:desk-text:gm:w': 'x',
			'canonry:desk-stopped:gm:w:e': 'x',
			'canonry:table-note:gm:w': '{}',
			'canonry:desk:other:w:q:1': '{}'
		});
		forgetDesk(store, 'gm');
		expect([...store.kept.keys()]).toEqual(['canonry:desk:other:w:q:1']);
	});

	it('takes the old table screen’s note once', () => {
		const store = storage({
			'canonry:table-note:gm:w': JSON.stringify({ note: 'He lied', targetEntityId: 'x' })
		});
		expect(takeOldNote(store, 'gm', 'w')).toEqual({ text: 'He lied', aboutId: 'x' });
		expect(takeOldNote(store, 'gm', 'w')).toBeNull();
	});
});
