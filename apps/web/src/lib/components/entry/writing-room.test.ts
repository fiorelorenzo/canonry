/**
 * LOR-2264: the ways the writing room's text was lost, one case each.
 */
import { describe, expect, it, vi } from 'vitest';
import {
	claimDraft,
	draftKey,
	draftsUnder,
	newEntryKey,
	readDraft,
	readNewEntry,
	readRules,
	rulesKey,
	whyNotSaved,
	writeStored,
	type DraftStorage
} from './writing-draft.ts';

function storage(): DraftStorage {
	const kept = new Map<string, string>();
	return {
		getItem: (key) => kept.get(key) ?? null,
		setItem: (key, value) => void kept.set(key, value),
		removeItem: (key) => void kept.delete(key),
		key: (i) => [...kept.keys()][i] ?? null,
		get length() {
			return kept.size;
		}
	};
}

describe('a new entry after a reload, a closed tab or Back', () => {
	it('is there again, and only for the account and world it was written in', () => {
		const store = storage();
		const draft = { name: 'Borin', body: 'A smith.', kind: 'character' };
		writeStored(store, newEntryKey('u', 'w'), draft);
		expect(readNewEntry(store, newEntryKey('u', 'w'))).toEqual(draft);
		expect(readNewEntry(store, newEntryKey('u', 'other'))).toBeNull();
		expect(readNewEntry(store, newEntryKey('other', 'w'))).toBeNull();
	});
});

describe('a rules page after a reload', () => {
	it('keeps its title and text apart from a new page', () => {
		const store = storage();
		const draft = { title: 'Soup', body: 'Costs 2.', base: '2027-01-01' };
		writeStored(store, rulesKey('u', 'w', 'p'), draft);
		expect(readRules(store, rulesKey('u', 'w', 'p'))).toEqual(draft);
		expect(readRules(store, rulesKey('u', 'w', null))).toBeNull();
	});
});

describe('two tabs writing the same entry', () => {
	const base = draftKey('u', 'e');
	const texts = (store: DraftStorage) =>
		draftsUnder(store, base, readDraft).map(({ draft }) => draft.body);

	it('each keeps its own text, and a third opens with the latest', () => {
		vi.useFakeTimers();
		const store = storage();
		writeStored(store, `${base}:one`, { body: 'from one', base: '' });
		vi.advanceTimersByTime(1000);
		writeStored(store, `${base}:two`, { body: 'from two', base: '' });
		expect(texts(store)).toEqual(['from two', 'from one']);
		expect(claimDraft(store, base, 'three', readDraft)?.body).toBe('from two');
		// Claimed, not copied: the same text is not offered twice.
		expect(texts(store)).toEqual(['from two', 'from one']);
		expect(readDraft(store, `${base}:three`)?.body).toBe('from two');
		// A tab with a text of its own keeps to it, whatever another wrote since.
		expect(claimDraft(store, base, 'one', readDraft)?.body).toBe('from one');
		vi.useRealTimers();
	});

	it('leaves the text of a tab still open where it is', () => {
		const store = storage();
		writeStored(store, `${base}:one`, { body: 'still being written', base: '' });
		expect(claimDraft(store, base, 'two', readDraft, new Set(['one']))).toBeNull();
		expect(readDraft(store, `${base}:one`)?.body).toBe('still being written');
		expect(draftsUnder(store, base, readDraft, new Set(['one']), 'two')).toEqual([]);
		// Once that tab is gone its text is taken up.
		expect(claimDraft(store, base, 'two', readDraft, new Set())?.body).toBe('still being written');
	});

	it('keeps more than one new entry of a world, and none of another', () => {
		const store = storage();
		const world = newEntryKey('u', 'w');
		for (const name of ['Borin', 'Mira']) {
			writeStored(store, `${world}:${name}`, { name, body: '', kind: null });
		}
		writeStored(store, `${newEntryKey('u', 'w2')}:x`, { name: 'Else', body: '', kind: null });
		const names = draftsUnder(store, world, readNewEntry).map(({ draft }) => draft.name);
		expect(names.sort()).toEqual(['Borin', 'Mira']);
	});
});

describe('a browser that keeps nothing', () => {
	it('says so, so that leaving can be asked about', () => {
		const full: DraftStorage = {
			...storage(),
			setItem: () => {
				throw new DOMException('full', 'QuotaExceededError');
			}
		};
		expect(writeStored(full, 'k', { a: 1 })).toBe(false);
	});
});

describe('a save that got no answer', () => {
	const answer = (body: string, ok = true) =>
		(async () => new Response(body, { status: ok ? 200 : 500 })) as typeof fetch;

	it('says the session expired only when there is none', async () => {
		expect(await whyNotSaved(answer('null'))).toBe('signedOut');
		expect(await whyNotSaved(answer('{"session":{}}'))).toBe('notSaved');
		expect(await whyNotSaved(answer('null', false))).toBe('notSaved');
		expect(
			await whyNotSaved((async () => {
				throw new TypeError('offline');
			}) as typeof fetch)
		).toBe('notSaved');
	});
});
