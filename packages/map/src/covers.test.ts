import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCovers } from './covers.ts';

/** The pictures asked for, each decoded when the test says. */
let asked: Array<{ src: string; done: () => void }> = [];
beforeEach(() => {
	asked = [];
	vi.stubGlobal(
		'Image',
		class {
			src = '';
			decode() {
				return new Promise<void>((done) => asked.push({ src: this.src, done }));
			}
		}
	);
});
afterEach(() => vi.unstubAllGlobals());

const settle = () => new Promise((done) => setTimeout(done));

describe('the pictures on the tokens (LOR-2261)', () => {
	it('asks for nothing more, and tells nobody, once destroyed', async () => {
		const loaded = vi.fn();
		const covers = createCovers(loaded);
		for (let i = 0; i < 20; i++) covers.get(`/${i}`);
		covers.destroy();
		for (const each of [...asked]) each.done();
		await settle();
		expect(asked).toHaveLength(8);
		expect(loaded).not.toHaveBeenCalled();
	});

	it('composes them all in one frame on a map that draws no more, and a few at a time otherwise', () => {
		const covers = createCovers(() => {});
		covers.frame();
		expect(covers.budget).toBeLessThan(100);
		covers.fades = false;
		covers.frame();
		expect(covers.budget).toBe(Infinity);
	});
});
