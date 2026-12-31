/** LV6: a short change is read as the old sentence over the new one. */
import { describe, expect, it } from 'vitest';
import { proseDiff } from './proseDiff.ts';
import { shortChange } from './short-change.ts';

describe('shortChange', () => {
	it('pairs the old sentence with the new one and marks what changed', () => {
		const [change] = shortChange(proseDiff('Mira keeps the inn.', 'Mira keeps the old inn.'))!;
		expect(change!.before!.every((run) => !run.changed)).toBe(true);
		expect(change!.after!.filter((run) => run.changed).map((run) => run.text)).toEqual(['old']);
	});

	it('gives an added sentence no old one', () => {
		const changes = shortChange(proseDiff('Mira keeps the inn.', 'Mira keeps the inn. It burned.'));
		expect(changes).toEqual([{ before: null, after: [{ text: 'It burned.', changed: true }] }]);
	});

	it('leaves a removal to the inline diff, which marks it proposed', () => {
		expect(
			shortChange(proseDiff('Mira keeps the inn. It burned.', 'Mira keeps the inn.'))
		).toBeNull();
	});

	it('leaves a long change to the inline diff', () => {
		const long = `Mira keeps the inn. ${'She waits and waits and waits. '.repeat(20)}`;
		expect(shortChange(proseDiff('Mira keeps the inn.', long))).toBeNull();
	});
});
