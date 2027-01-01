import { describe, expect, it } from 'vitest';
import { boxBetween, boxKey, MIN_SIDE, moveBox, resizeBox } from './region-box.ts';

describe('the marked box', () => {
	it('stays inside the picture however it was dragged', () => {
		expect(boxBetween(0.8, 1.4, -0.2, 0.5)).toEqual({ x: 0, y: 0.5, w: 0.8, h: 0.5 });
		const box = { x: 0.5, y: 0.5, w: 0.4, h: 0.4 };
		expect(moveBox(box, 1, -1)).toEqual({ x: 0.6, y: 0, w: 0.4, h: 0.4 });
		expect(resizeBox(box, 1, -1)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: MIN_SIDE });
	});

	it('moves with the arrows, resizes with Shift and ignores other keys', () => {
		const box = { x: 0.2, y: 0.2, w: 0.2, h: 0.2 };
		expect(boxKey(box, 'ArrowRight', false)?.x).toBeCloseTo(0.22);
		expect(boxKey(box, 'ArrowDown', true)?.h).toBeCloseTo(0.22);
		expect(boxKey(box, 'a', false)).toBeNull();
	});
});
