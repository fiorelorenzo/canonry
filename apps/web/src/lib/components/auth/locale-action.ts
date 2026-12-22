/**
 * Where the language switch posts: the page's own `setLocale`, keeping the rest of the
 * address. Without scripting the address it posts to is the one the reader ends up on, so a
 * reset token, a sent state or a signed authorization request has to come along.
 */
export function localeAction(search: string): string {
	const kept = search
		.slice(1)
		.split('&')
		.filter((part) => part && !part.startsWith('/'));
	return ['?/setLocale', ...kept].join('&');
}
