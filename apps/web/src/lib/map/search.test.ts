import { describe, expect, it, vi } from 'vitest';
import { createSearch } from './search.ts';

describe('the search of the map (LOR-2269)', () => {
	const answers = new Map<string, (hits: string[]) => void>();
	const fetched = (q: string) => new Promise<string[]>((done) => answers.set(q, done));

	it('takes on Enter the first answer to what is typed, not to what was', async () => {
		const search = createSearch(fetched, () => {});
		search.ask('is');
		search.ask('ise');
		answers.get('is')!(['Isaac']);
		const first = search.first();
		answers.get('ise')!(['Iselde']);
		expect(await first).toBe('Iselde');
	});

	it('takes nothing when more was typed while it waited, and never shows a late answer', async () => {
		const show = vi.fn();
		const search = createSearch(fetched, show);
		search.ask('a');
		const first = search.first();
		search.ask('ab');
		answers.get('ab')!(['Abel']);
		answers.get('a')!(['Anna']);
		expect(await first).toBeUndefined();
		await Promise.resolve();
		expect(show.mock.calls).toEqual([[['Abel']]]);
	});
});
