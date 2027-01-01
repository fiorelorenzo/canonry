/** The arithmetic of the marked box (LOR-2265): fractions of the picture, never outside it. */
import type { Region } from '@canonry/media';

/** Narrower than this a box cannot be grabbed, and a press is not a drag. */
export const MIN_SIDE = 0.06;
export const STEP = 0.02;
export const FIRST_BOX: Region = { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The box between two points of the picture. */
export function boxBetween(ax: number, ay: number, bx: number, by: number): Region {
	const [x0, x1] = [ax, bx].map((v) => clamp(v, 0, 1)).sort((a, b) => a - b) as [number, number];
	const [y0, y1] = [ay, by].map((v) => clamp(v, 0, 1)).sort((a, b) => a - b) as [number, number];
	return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function moveBox(box: Region, dx: number, dy: number): Region {
	return { ...box, x: clamp(box.x + dx, 0, 1 - box.w), y: clamp(box.y + dy, 0, 1 - box.h) };
}

/** Grows or shrinks from its lower right corner. */
export function resizeBox(box: Region, dw: number, dh: number): Region {
	return {
		...box,
		w: clamp(box.w + dw, MIN_SIDE, 1 - box.x),
		h: clamp(box.h + dh, MIN_SIDE, 1 - box.y)
	};
}

/** What the arrows do: move, or with Shift resize. Null for any other key. */
export function boxKey(box: Region, key: string, shift: boolean): Region | null {
	const way = {
		ArrowLeft: [-STEP, 0],
		ArrowRight: [STEP, 0],
		ArrowUp: [0, -STEP],
		ArrowDown: [0, STEP]
	}[key];
	if (!way) return null;
	const [dx, dy] = way as [number, number];
	return shift ? resizeBox(box, dx, dy) : moveBox(box, dx, dy);
}
