import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AskField from '#lib/components/copilot/AskField.svelte';
import Cost from './Cost.svelte';

const account = vi.hoisted(() => ({ remaining: 0 }));
vi.mock('$app/state', () => ({
	page: {
		url: new URL('http://localhost/w/reach'),
		route: { id: '/w/[universe]' },
		params: { universe: 'reach' },
		get data() {
			return { locale: 'en', shellQuota: { remaining: account.remaining, held: 0 }, askCredits: 2 };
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

	it("stops the Loremaster's field only once there is a question", () => {
		const field = (value: string) =>
			render(AskField, {
				props: {
					value,
					presence: { face: 'idle', sentence: 'Ready.' },
					locale: 'en',
					open: false,
					search: false,
					sendable: value !== '',
					credits: 2,
					placeholder: 'Ask something',
					label: 'Loremaster',
					sendLabel: 'Ask',
					onSubmit: () => {}
				}
			}).body;
		expect(field('')).not.toContain('data-short');
		expect(field('Who is Aldric?')).toContain('data-short');
		expect(field('')).toContain('2 credits');
	});
});
