import { describe, expect, it } from 'vitest';
import { predictionImageUrls } from './replicate-provider.js';

describe('predictionImageUrls', () => {
	it('reads a single-string output (prunaai/p-image shape)', () => {
		expect(predictionImageUrls({ output: 'https://replicate.delivery/one.png' })).toEqual([
			'https://replicate.delivery/one.png'
		]);
	});

	it('reads an array output (black-forest-labs/flux-schnell batch shape)', () => {
		const urls = ['https://replicate.delivery/a.png', 'https://replicate.delivery/b.png'];
		expect(predictionImageUrls({ output: urls })).toEqual(urls);
	});

	it('drops non-string entries from an array output rather than throwing', () => {
		expect(predictionImageUrls({ output: ['https://x/a.png', null, 42] })).toEqual([
			'https://x/a.png'
		]);
	});

	it('returns an empty array for a missing or unrecognised output shape', () => {
		expect(predictionImageUrls({})).toEqual([]);
		expect(predictionImageUrls({ output: { nested: true } })).toEqual([]);
	});
});
