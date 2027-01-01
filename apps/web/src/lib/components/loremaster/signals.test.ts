import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	forgetCounts,
	loremasterSignals,
	refreshLoremaster,
	watchCounts
} from './signals.svelte.ts';

const reply = (pending: number, savePlanRunning: boolean) =>
	Response.json({ pending, savePlanRunning });

const fetchMock = vi.fn<(url: string) => Promise<Response>>();
const tab = { hidden: false };

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('fetch', fetchMock);
	vi.stubGlobal('document', tab);
	tab.hidden = false;
	fetchMock.mockReset();
	forgetCounts();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('reading the counts again', () => {
	it('keeps the newer reply when an older request answers last', async () => {
		let answerFirst!: (response: Response) => void;
		fetchMock
			.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
			.mockImplementationOnce(async () => reply(1, false));
		const first = refreshLoremaster('a');
		await refreshLoremaster('a');
		answerFirst(reply(9, true));
		await first;
		expect(loremasterSignals.counts).toEqual({
			universeSlug: 'a',
			pending: 1,
			savePlanRunning: false
		});
	});

	it('drops a reply that was asked for before the page loaded fresh data', async () => {
		let answer!: (response: Response) => void;
		fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
		const asked = refreshLoremaster('a');
		forgetCounts();
		answer(reply(9, true));
		await asked;
		expect(loremasterSignals.counts).toBeNull();
	});
});

describe('watching a save plan', () => {
	it('stops asking once the universe or the session is gone', async () => {
		fetchMock.mockImplementation(async () => new Response(null, { status: 404 }));
		watchCounts('a');
		await vi.advanceTimersByTimeAsync(20_000);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('asks again after a failure that may pass, and stops when the plan is done', async () => {
		fetchMock
			.mockImplementationOnce(async () => new Response(null, { status: 503 }))
			.mockImplementation(async () => reply(2, false));
		watchCounts('a');
		await vi.advanceTimersByTimeAsync(20_000);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(loremasterSignals.counts?.pending).toBe(2);
	});

	it('never has two requests in flight', async () => {
		fetchMock.mockImplementation(() => new Promise(() => {}));
		watchCounts('a');
		await vi.advanceTimersByTimeAsync(20_000);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not ask while the tab is hidden', async () => {
		fetchMock.mockImplementation(async () => reply(0, false));
		tab.hidden = true;
		watchCounts('a');
		await vi.advanceTimersByTimeAsync(20_000);
		expect(fetchMock).not.toHaveBeenCalled();
		tab.hidden = false;
		await vi.advanceTimersByTimeAsync(2_000);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('stops asking once the import has ended', async () => {
		const sign = { jobId: 'j', state: 'finished', pending: 3 };
		fetchMock.mockImplementation(async () =>
			Response.json({ pending: 3, savePlanRunning: false, importSign: sign })
		);
		watchCounts('a');
		await vi.advanceTimersByTimeAsync(20_000);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});
