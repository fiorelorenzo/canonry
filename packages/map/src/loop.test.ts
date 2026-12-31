/** LOR-2234: when the map's frame loop asks for a frame, and when it must not. */
import { describe, expect, it } from 'vitest';
import { createLoop } from './loop.ts';

function fake() {
	const asked = new Map<number, (now: number) => void>();
	let next = 0;
	return {
		asked,
		frames: {
			request: (run: (now: number) => void) => (asked.set(++next, run), next),
			cancel: (id: number) => void asked.delete(id)
		},
		/** Runs what was asked for, once. */
		turn(now: number) {
			const due = [...asked];
			asked.clear();
			for (const [, run] of due) run(now);
		}
	};
}

describe('the frame loop', () => {
	it('runs while there is more to show and stops when there is not', () => {
		const clock = fake();
		let left = 3;
		const steps: number[] = [];
		const loop = createLoop((seconds) => (steps.push(seconds), --left > 0), clock.frames);
		loop.wake();
		loop.wake();
		expect(clock.asked.size).toBe(1);
		for (let t = 0; t < 10; t++) clock.turn(t * 20);
		expect(steps).toEqual([1 / 60, 0.02, 0.02]);
		expect(clock.asked.size).toBe(0);
	});

	it.each([
		['the page is hidden', { pageHidden: true }],
		['the map is off screen', { onScreen: false }],
		['nothing may move', { still: true }]
	])('asks for nothing when %s', (_, state) => {
		const clock = fake();
		const loop = createLoop(() => true, clock.frames);
		loop.wake();
		loop.set(state);
		expect(clock.asked.size).toBe(0);
		loop.wake();
		expect(clock.asked.size).toBe(0);
		loop.set({ pageHidden: false, onScreen: true, still: false });
		expect(clock.asked.size).toBe(1);
	});
});
