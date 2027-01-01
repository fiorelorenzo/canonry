import { describe, expect, it } from 'vitest';
import { withSecurityHeaders } from './security-headers.js';

describe('withSecurityHeaders', () => {
	it('keeps the answer and adds the headers, also where the headers cannot be changed', async () => {
		const fixed = Response.redirect('https://canonry.test/elsewhere', 303);
		expect(() => fixed.headers.set('x', 'y')).toThrow();

		const moved = withSecurityHeaders(fixed);
		expect(moved.status).toBe(303);
		expect(moved.headers.get('location')).toBe('https://canonry.test/elsewhere');
		expect(moved.headers.get('x-frame-options')).toBe('DENY');

		const page = withSecurityHeaders(
			new Response('text', { status: 404, headers: { 'content-security-policy': 'kept' } })
		);
		expect(page.status).toBe(404);
		expect(await page.text()).toBe('text');
		expect(page.headers.get('content-security-policy')).toBe('kept');
		expect(page.headers.get('x-content-type-options')).toBe('nosniff');
		expect(withSecurityHeaders(new Response(null, { status: 204 })).status).toBe(204);
	});

	it('keeps a signed-in page out of every cache, and nothing else', () => {
		const cached = (type: string, signedIn: boolean, cache?: string) => {
			const headers = new Headers({ 'content-type': type });
			if (cache) headers.set('cache-control', cache);
			const response = withSecurityHeaders(new Response('', { headers }), signedIn);
			return response.headers.get('cache-control');
		};
		expect(cached('text/html', true)).toBe('private, no-store');
		expect(cached('text/html', false)).toBeNull();
		expect(cached('image/webp', true)).toBeNull();
		expect(cached('text/html', true, 'private, max-age=60')).toBe('private, max-age=60');
	});
});
