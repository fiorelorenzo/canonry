import { describe, expect, it } from 'vitest';
import { alignment, blend, seam, ssim, type Gray } from './pixels.js';

const SIDE = 64;

/** A textured picture, moved right by `shift` pixels. */
function picture(shift = 0): Gray {
	const data = new Uint8Array(SIDE * SIDE);
	for (let y = 0; y < SIDE; y++) {
		for (let x = 0; x < SIDE; x++) {
			const from = x - shift;
			data[y * SIDE + x] = (from * from * 7 + y * y * 13 + from * y * 3) & 255;
		}
	}
	return { data, width: SIDE, height: SIDE };
}

describe('the numbers that need no judge', () => {
	it('leaves out the box a retouch was allowed to change', () => {
		const before = picture();
		const after = picture();
		for (let y = 0; y < SIDE / 2; y++) after.data.fill(0, y * SIDE, y * SIDE + SIDE);
		const box = { x: 0, y: 0, w: 1, h: 0.5 };
		expect(ssim(before, after, { except: box })).toBeCloseTo(1);
		expect(ssim(before, after, { within: box })).toBeLessThan(0.2);
	});

	it('finds how far a drawing moved', () => {
		expect(alignment(picture(), picture(3))).toMatchObject({ dx: 3, dy: 0 });
		expect(alignment(picture(), picture())).toMatchObject({ dx: 0, dy: 0 });
	});

	it("takes only the marked box from the edit and says how visible the box's border is", () => {
		const base = new Uint8Array(SIDE * SIDE * 3).fill(10);
		const edit = new Uint8Array(SIDE * SIDE * 3).fill(110);
		const box = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
		const out = blend(base, edit, SIDE, SIDE, box, 0.05);
		const at = (x: number, y: number) => out[(y * SIDE + x) * 3];
		expect(at(4, 4)).toBe(10);
		expect(at(32, 32)).toBe(110);
		expect(at(16, 32)).toBe(10);
		expect(seam(base, edit, SIDE, SIDE, box)).toBe(100);
		expect(seam(base, base, SIDE, SIDE, box)).toBe(0);
	});
});
