/** LOR-2273: the language switch on the signed-out home posts to an action that exists. */
import { describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server.ts';

describe('the home page language switch', () => {
	it('keeps the chosen language in the cookie', async () => {
		const set = vi.fn();
		const body = new FormData();
		body.set('locale', 'it');
		const result = await actions.setLocale!({
			request: new Request('http://x.test/?/setLocale', { method: 'POST', body }),
			cookies: { set }
		} as never);

		expect(result).toEqual({ locale: 'it' });
		expect(set).toHaveBeenCalledWith(
			'canonry_locale',
			'it',
			expect.objectContaining({ path: '/' })
		);
	});
});
