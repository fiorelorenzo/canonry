/** LOR-2288: what a roll says, the same at its moment and in the list of the session. */
import { describe, expect, it } from 'vitest';
import { indexWorld } from '#lib/desk/world.ts';
import { messages } from '#lib/i18n/index.ts';
import { logLine, readRoll, thrown } from './words.ts';

const t = messages('it').desk;
const words = {
	index: indexWorld({ entries: [], ties: [], rules: [], sounds: [] }),
	t,
	safe: false,
	nextTurn: '',
	undoable: ''
};

const roll = (more: object) => ({
	kind: 'roll' as const,
	label: 'd20',
	total: 20,
	rolls: [20],
	sides: 20,
	...more
});

describe('a roll', () => {
	it('tells the hand advantage left out, and what was added', () => {
		const up = roll({ advantage: 'advantage', rolls: [4, 12], total: 15 });
		expect(readRoll(up)).toEqual({ kept: [12], dropped: [4], plus: 3, natural: null });
		expect(readRoll(roll({ advantage: 'disadvantage', rolls: [4, 12], total: 4 })).kept).toEqual([
			4
		]);
		expect(logLine(up, words)).toBe('d20 con vantaggio: 15 (12, scartato 4)');
	});

	it('tells a natural 20 or 1 apart, on a d20 alone', () => {
		expect(logLine(roll({}), words)).toBe('d20: 20 · 20 naturale');
		expect(readRoll(roll({ rolls: [1], total: 6 })).natural).toBe(1);
		expect(readRoll(roll({ sides: 100 })).natural).toBeNull();
		expect(readRoll(roll({ rolls: [20, 20], total: 40 })).natural).toBeNull();
	});

	it('keeps the sides and the advantage of what was thrown', () => {
		const thrownRoll = thrown({
			kind: 'roll',
			dice: { count: 1, sides: 20, plus: 0 },
			advantage: 'advantage',
			label: ''
		});
		expect(thrownRoll).toMatchObject({ sides: 20, advantage: 'advantage' });
		expect(thrownRoll.rolls).toHaveLength(2);
	});
});
