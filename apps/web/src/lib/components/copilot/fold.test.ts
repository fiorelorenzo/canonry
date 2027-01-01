/** LOR-2256: folding gives the keyboard back, and keeps the conversation. */
import { describe, expect, it } from 'vitest';
import { focusAfterFold, keepsOpen } from './fold.ts';

const element = (name: string) => ({ name, isConnected: true });
const field = element('field');
const send = element('send');
const link = element('link');
const inBar = (candidate: { name: string }) => candidate === field || candidate === send;

describe('where the keyboard goes when the bar folds', () => {
	it('goes back to what had it before the bar opened', () => {
		expect(focusAfterFold({ opener: link, inBar, field, send, touch: false })).toBe(link);
	});

	it('stays in the bar when it came from there, or what opened it has gone', () => {
		for (const opener of [null, field, { ...link, isConnected: false }]) {
			expect(focusAfterFold({ opener, inBar, field, send, touch: false })).toBe(field);
		}
	});

	it('is the send button on touch, where the field would open the keyboard', () => {
		expect(focusAfterFold({ opener: null, inBar, field, send, touch: true })).toBe(send);
	});
});

describe('opening a page from the conversation', () => {
	it('stays open over an entry or a rules page with room beside it, and folds elsewhere', () => {
		expect(keepsOpen('/w/[universe]/e/[slug]', true, false)).toBe(true);
		expect(keepsOpen('/w/[universe]/rules/[id]', true, false)).toBe(true);
		expect(keepsOpen('/w/[universe]/e/[slug]', true, true)).toBe(false);
		expect(keepsOpen('/w/[universe]/proposals', true, false)).toBe(false);
		expect(keepsOpen('/w/[universe]/e/[slug]', false, false)).toBe(false);
	});
});
