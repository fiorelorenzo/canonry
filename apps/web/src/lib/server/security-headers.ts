/**
 * The headers every answer carries (LOR-1968). The content security policy is SvelteKit's
 * (`vite.config.ts`), because it needs the nonce of each page.
 */
import { isPlayersPath } from '#lib/publicSurface.ts';

const HEADERS: Record<string, string> = {
	// A stored file is what its row says it is, never what a browser guesses from its bytes.
	'x-content-type-options': 'nosniff',
	// The address of a page names a world and an entry: another site is told neither.
	'referrer-policy': 'same-origin',
	// `frame-ancestors` for the browsers that only read this one, and for answers that are no page.
	'x-frame-options': 'DENY',
	// This host only: a deployment decides for its own subdomains. Browsers ignore it over http.
	'strict-transport-security': 'max-age=31536000',
	'permissions-policy': 'camera=(), geolocation=(), payment=(), usb=()'
};

export function withSecurityHeaders(response: Response, signedIn = false, pathname = ''): Response {
	// The headers of a response that came from a fetch cannot be changed.
	const answer = new Response(response.body, response);
	for (const [name, value] of Object.entries(HEADERS)) answer.headers.set(name, value);
	// LOR-2273: a wiki is for the people who were given its address, not for search engines.
	if (isPlayersPath(pathname)) answer.headers.set('x-robots-tag', 'noindex, nofollow');
	// LOR-2257: a signed-in page is in no cache, so Back after sign-out asks the server again.
	const page = answer.headers.get('content-type')?.startsWith('text/html');
	if (signedIn && page && !answer.headers.has('cache-control')) {
		answer.headers.set('cache-control', 'private, no-store');
	}
	return answer;
}
