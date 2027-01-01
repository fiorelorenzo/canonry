import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Composer from '#lib/components/copilot/Composer.svelte';
import LoremasterPane from '#lib/components/copilot/LoremasterPane.svelte';
import Cost from './Cost.svelte';

const account = vi.hoisted(() => ({ remaining: 0 }));
vi.mock('$app/state', () => ({
	page: {
		url: new URL('http://localhost/w/reach'),
		route: { id: '/w/[universe]' },
		params: { universe: 'reach' },
		get data() {
			return { locale: 'en', shellQuota: { remaining: account.remaining }, askCredits: 2 };
		}
	}
}));
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));

beforeEach(() => (account.remaining = 0));

const short = (props: { credits: number; needs?: number }) =>
	render(Cost, { props: { what: 'A thing.', ...props } }).body.includes('data-short');

describe('when a short balance stops a press', () => {
	it('stops a price it cannot pay, and nothing that costs nothing', () => {
		account.remaining = 1;
		expect(short({ credits: 2 })).toBe(true);
		// The GM's own key, on an account that has gone below zero.
		account.remaining = -3;
		expect(short({ credits: 0 })).toBe(false);
	});

	it('lets several drafts go while one of them can be paid', () => {
		account.remaining = 2;
		expect(short({ credits: 3, needs: 1 })).toBe(false);
		account.remaining = 0;
		expect(short({ credits: 3, needs: 1 })).toBe(true);
	});

	const world = { universeSlug: 'reach', universes: [], locale: 'en', aiEnabled: true } as const;

	it('leaves the bar that opens the Loremaster alone while nothing is written', () => {
		const { body } = render(LoremasterPane, {
			props: { ...world, universeName: 'Reach', askCredits: 2, periodEnd: null } as never
		});
		expect(body).not.toContain('data-short');
		// The price in words, which an `aria-label` on the button would hide.
		expect(body).toMatch(/<button[^>]*type="submit"(?![^>]*aria-label)[^>]*>[\s\S]*?2 credits/);
	});

	it('stops the composer only once there is a question, and says its price in words', () => {
		const send = (question: string) =>
			render(Composer, { props: { ...world, askCredits: 2, question, onAsk: () => {} } as never })
				.body;
		expect(send('')).not.toContain('data-short');
		expect(send('Who is Aldric?')).toContain('data-short');
		expect(send('')).toContain('2 credits');
		expect(send('')).not.toContain('aria-label="Send');
	});
});
