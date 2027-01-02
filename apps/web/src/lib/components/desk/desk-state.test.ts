/**
 * LOR-2283: what the desk keeps on the screen and on the device. Covering the screen closes
 * whatever is open, and a reload without a network shows the session as it was left.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action } from '#lib/desk/evening.ts';
import { DeskState, type Panel } from './desk.svelte.ts';

function storage() {
	const kept = new Map<string, string>();
	return {
		get length() {
			return kept.size;
		},
		key: (i: number) => [...kept.keys()][i] ?? null,
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key)
	};
}

let online = true;

beforeEach(() => {
	online = true;
	vi.stubGlobal('localStorage', storage());
	vi.stubGlobal('document', { cookie: '' });
	vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
	vi.stubGlobal('navigator', {
		get onLine() {
			return online;
		}
	});
	vi.stubGlobal('fetch', async (url: string) => {
		if (!online) throw new TypeError('Failed to fetch');
		return new Response('', { status: url === '/healthz' ? 200 : 404 });
	});
});
afterEach(() => vi.unstubAllGlobals());

const desk = (eveningId: string | null, filed: Action[] = []) =>
	new DeskState({ universeSlug: 'v', userId: 'gm', eveningId, filed }, () => {});

const did = (evening: string, id: string, deed: object) =>
	({ id, evening, at: '2027-01-02T20:00:00.000Z', ...deed }) as Action;

const panels: Panel[] = [
	{ kind: 'entry', id: 'a' },
	{ kind: 'rules', page: 'p' },
	{ kind: 'list', list: 'help' },
	{ kind: 'list', list: 'hidden' },
	{ kind: 'list', list: 'last' },
	{ kind: 'reveal', id: 'a', sentence: null },
	{ kind: 'question', question: { title: '', body: '', confirm: '', run: () => {} } },
	{ kind: 'answer', question: 'q' },
	{ kind: 'credits', title: '', cost: 2 }
];

describe('covering the screen', () => {
	it.each(panels)('closes an open $kind panel', (panel) => {
		const state = desk('e');
		state.panel = panel;
		state.cover(true);
		expect(state.panel).toBeNull();
	});

	it('closes the list of what was done', () => {
		const state = desk('e');
		state.logOpen = true;
		state.cover(true);
		expect(state.logOpen).toBe(false);
	});
});

describe('a reload without a network', () => {
	const start = did('e2', '1', { kind: 'start', sessionId: 's', placeId: null, present: [] });
	const moved = did('e2', '2', { kind: 'place', placeId: 'inn' });

	/** The page kept for a reload was taken before the session started. */
	async function reloadOffline() {
		online = false;
		const state = desk(null);
		state.open();
		await vi.waitFor(() => expect(state.offline).toBe(true));
		return state;
	}

	it('shows the session that was running, with what was done in it', async () => {
		const before = desk(null);
		before.open();
		await vi.waitFor(() => expect(localStorage.length).toBeGreaterThan(0));
		before.take({ eveningId: 'e2', filed: [start] });
		before.heard(moved);

		const after = await reloadOffline();
		expect(after.eveningId).toBe('e2');
		expect(after.actions.map((action) => action.id)).toEqual(['1', '2']);
		before.destroy();
		after.destroy();
	});

	it('does not bring back a session that was closed', async () => {
		const before = desk('e1', []);
		before.open();
		await vi.waitFor(() => expect(localStorage.length).toBeGreaterThan(0));
		before.take({ eveningId: null, filed: [] });

		online = false;
		const after = desk('e1');
		after.open();
		await vi.waitFor(() => expect(after.offline).toBe(true));
		expect(after.eveningId).toBeNull();
		before.destroy();
		after.destroy();
	});
});
