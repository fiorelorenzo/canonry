/** LOR-2234: what the map on a canvas does around its engine, with the page stubbed out. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLiveMap } from './live-map.ts';

afterEach(() => vi.unstubAllGlobals());

/** A page with nothing in it, whose fonts are ready when `ready` says so. */
function page(ready: Promise<void>) {
	const frame = vi.fn<(run: (now: number) => void) => number>(() => 1);
	class Observer {
		observe() {}
		disconnect() {}
	}
	const listens = { addEventListener() {}, removeEventListener() {} };
	vi.stubGlobal('window', {
		matchMedia: () => ({ matches: false, ...listens }),
		devicePixelRatio: 1
	});
	vi.stubGlobal('document', { documentElement: {}, hidden: false, fonts: { ready }, ...listens });
	vi.stubGlobal('ResizeObserver', Observer);
	vi.stubGlobal('IntersectionObserver', Observer);
	vi.stubGlobal('MutationObserver', Observer);
	vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#000', fontFamily: 'x' }));
	vi.stubGlobal('requestAnimationFrame', frame);
	vi.stubGlobal('cancelAnimationFrame', () => {});
	const canvas = { getContext: () => ({}), style: {}, ...listens };
	return { frame, canvas: canvas as unknown as HTMLCanvasElement };
}

describe('the fonts arriving late', () => {
	/** The frames asked for when the fonts arrive on a map at rest. */
	const late = async (destroy: boolean) => {
		const { promise: ready, resolve: arrive } = Promise.withResolvers<void>();
		const { frame, canvas } = page(ready);
		const map = createLiveMap(canvas);
		// The frame it asks for at birth runs, finds nothing to do and asks for no other.
		frame.mock.lastCall?.[0](0);
		frame.mockClear();
		if (destroy) map.destroy();
		arrive();
		await ready;
		return frame.mock.calls.length;
	};

	it('draws the map again', async () => {
		expect(await late(false)).toBe(1);
	});

	it('asks for no frame once the map is gone', async () => {
		expect(await late(true)).toBe(0);
	});
});
