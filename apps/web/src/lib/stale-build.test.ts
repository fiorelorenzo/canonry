import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';
import { reloadForNewBuild, restoreTyped } from './stale-build.ts';

const app = vi.hoisted(() => ({
	check: vi.fn<() => Promise<boolean>>(),
	data: {} as { user?: { id: string } }
}));
vi.mock('$app/state', () => ({ updated: { check: app.check }, page: { data: app.data } }));

function field(id: string, value: string, type = 'text') {
	return { id, name: '', type, value, defaultValue: '', dispatchEvent: vi.fn() };
}

const reload = vi.fn();
let fields: ReturnType<typeof field>[];

beforeEach(() => {
	const kept = new Map<string, string>();
	vi.stubGlobal('sessionStorage', {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value)
	});
	vi.stubGlobal('location', { pathname: '/w/a', reload });
	vi.stubGlobal('document', {
		querySelectorAll: () => fields,
		getElementById: (id: string) => fields.find((each) => each.id === id) ?? null,
		getElementsByName: () => []
	});
	app.check.mockResolvedValue(true);
	app.data.user = { id: 'gm' };
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
	quickAskState.draft = '';
});

/** The page typed in, lost to a deploy and loaded again. */
async function typedAndReloaded(): Promise<void> {
	fields = [field('name', 'The Rat'), field('secret', 'hunter2', 'password')];
	quickAskState.draft = 'Who runs the pier?';
	await reloadForNewBuild();
	quickAskState.draft = '';
	fields = [field('name', ''), field('secret', '', 'password')];
}

describe('a file of the page that cannot be had', () => {
	it('loads the page again once when the server serves another build, and no more', async () => {
		fields = [];
		await Promise.all([reloadForNewBuild(), reloadForNewBuild()]);
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('leaves the page alone when the build is the same one', async () => {
		fields = [];
		app.check.mockResolvedValue(false);
		await reloadForNewBuild();
		expect(reload).not.toHaveBeenCalled();
	});

	it('leaves the page alone when the server does not answer', async () => {
		fields = [];
		app.check.mockRejectedValue(new TypeError('Failed to fetch'));
		await reloadForNewBuild();
		expect(reload).not.toHaveBeenCalled();
	});

	it('keeps what was typed, and never a password', async () => {
		await typedAndReloaded();
		restoreTyped('gm');
		expect(fields[0]!.value).toBe('The Rat');
		expect(fields[0]!.dispatchEvent).toHaveBeenCalled();
		expect(fields[1]!.value).toBe('');
		expect(quickAskState.draft).toBe('Who runs the pier?');
	});

	it.each([
		['another account', 'other'],
		['nobody', undefined]
	])('gives it to %s never, not even its owner afterwards', async (_, userId) => {
		await typedAndReloaded();
		restoreTyped(userId);
		restoreTyped('gm');
		expect(fields[0]!.value).toBe('');
		expect(quickAskState.draft).toBe('');
	});

	it('drops it after ten minutes', async () => {
		vi.useFakeTimers();
		await typedAndReloaded();
		vi.advanceTimersByTime(10 * 60_000 + 1);
		restoreTyped('gm');
		expect(fields[0]!.value).toBe('');
		expect(quickAskState.draft).toBe('');
	});

	it('puts it back only on the page it was typed on', async () => {
		await typedAndReloaded();
		vi.stubGlobal('location', { pathname: '/w/b', reload });
		restoreTyped('gm');
		expect(fields[0]!.value).toBe('');
	});
});
