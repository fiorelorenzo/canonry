/**
 * The queue's cards across a reload (LOR-1595): what is on screen is always the card of the row
 * a key decides, and it does not go away under the GM while it is read again.
 */
import { describe, expect, it } from 'vitest';
import { CardCache } from './card-cache.svelte.ts';
import type { ShownCard } from './DecisionCard.svelte';

function change(id: string, rationale: string, notAdmitted: object | null = null): ShownCard {
	return { type: 'change', candidate: { id, rationale, notAdmitted }, sentence: null } as never;
}
const rationaleOf = (card: ShownCard | null) =>
	card?.type === 'change' ? card.candidate.rationale : null;
const row = (id: string) => ({ id, card: 'change', outcome: 'pending' });

describe('CardCache', () => {
	it('never shows the card a reload brought for another row', async () => {
		const cache = new CardCache(async (id) => change(id, `${id} read again`));
		cache.put(row('x'), change('x', 'x'));

		// The list now starts with y, so the reload's own card is y's while x is in view.
		await cache.reload(row('x'), change('y', 'y'));

		expect(rationaleOf(cache.get(row('x')))).toBe('x read again');
	});

	it('keeps the card in view while it is read again, with what a refusal said', async () => {
		const { promise, resolve } = Promise.withResolvers<ShownCard>();
		const cache = new CardCache(() => promise);
		cache.put(row('x'), change('x', 'before', { typeKey: 'knows' }));
		cache.put(row('other'), change('other', 'other'));

		const reloading = cache.reload(row('x'), null);
		expect(rationaleOf(cache.get(row('x')))).toBe('before');
		expect(cache.has(row('other'))).toBe(false);
		resolve(change('x', 'after'));
		await reloading;

		const card = cache.get(row('x'));
		expect(rationaleOf(card)).toBe('after');
		expect(card?.type === 'change' && card.candidate.notAdmitted).toEqual({ typeKey: 'knows' });
	});

	it('reads again a card that was being read when all of them were dropped', async () => {
		const first = Promise.withResolvers<ShownCard>();
		let reads = 0;
		const cache = new CardCache(async (id) =>
			++reads === 1 ? first.promise : change(id, 'after the join')
		);
		cache.put(row('seen'), change('seen', 'seen'));

		const loading = cache.load(row('x'));
		cache.clear();
		first.resolve(change('x', 'before the join'));
		await loading;

		expect(cache.has(row('seen'))).toBe(false);
		expect(rationaleOf(cache.get(row('x')))).toBe('after the join');
	});

	it('files nothing under a row whose card it is not', async () => {
		const cache = new CardCache(async () => change('y', 'y'));
		await cache.load(row('x'));
		expect(cache.get(row('x'))).toBeNull();
	});

	it('reads again a card that was on its way when the cards were reloaded', async () => {
		const answers = [change('y', 'before the accept'), change('y', 'after the accept')];
		const first = Promise.withResolvers<void>();
		let reads = 0;
		const cache = new CardCache(async (id) => {
			if (id !== 'y') return change(id, id);
			const answer = answers[reads++]!;
			if (reads === 1) await first.promise;
			return answer;
		});
		const loading = cache.load(row('y'));
		await cache.reload(row('x'), null);
		first.resolve();
		await loading;
		expect(rationaleOf(cache.get(row('y')))).toBe('after the accept');
	});
});
