/**
 * LOR-1597: the new entry page's own behaviour that needs no database: when its shortcut may
 * post, and what a screen reader is told while the GM types.
 */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import NewEntry from './+page.svelte';
import { mayRequestSave } from './may-save.ts';
import { mayLeave } from './may-leave.ts';

const t = messages('en').universe.index.newEntry;

describe('mayRequestSave', () => {
	it('posts once: never while a save is on its way', () => {
		const ready = { blocked: false, existing: false, saving: false };
		expect(mayRequestSave(ready)).toBe(true);
		expect(mayRequestSave({ ...ready, saving: true })).toBe(false);
		expect(mayRequestSave({ ...ready, blocked: true })).toBe(false);
		expect(mayRequestSave({ ...ready, existing: true })).toBe(false);
	});
});

describe('mayLeave', () => {
	const offered = '/w/u/e/tide-market';

	it('goes without asking to the entry the page offers, where Back still finds the text', () => {
		const leaving = { unsaved: true, saving: false, willUnload: false, offered };
		expect(mayLeave({ ...leaving, to: offered })).toBe(true);
		expect(mayLeave({ ...leaving, to: '/w/u/entries' })).toBe(false);
		// Closing or reloading the tab keeps nothing, whatever it was headed for.
		expect(mayLeave({ ...leaving, to: offered, willUnload: true })).toBe(false);
		expect(mayLeave({ ...leaving, to: '/w/u/entries', unsaved: false })).toBe(true);
		expect(mayLeave({ ...leaving, to: '/w/u/e/new-one', saving: true })).toBe(true);
	});
});

describe('/w/[universe]/entries/new: what is announced', () => {
	it('is the one line that says the kind, and not the quote or the buttons around it', () => {
		const data = {
			locale: 'en',
			current: { slug: 'u', name: 'U' },
			mentionTargets: [],
			initialName: 'The Old Place'
		};
		const body = render(NewEntry, { props: { data, form: null } as never }).body;
		const live = [...body.matchAll(/<(\w+)[^>]*aria-live="polite"[^>]*>([\s\S]*?)<\/\1>/g)];
		expect(live).toHaveLength(1);
		expect(live[0]![2]!.replace(/<!--[\s\S]*?-->/g, '').trim()).toBe(t.looksLike('Place'));
	});
});
