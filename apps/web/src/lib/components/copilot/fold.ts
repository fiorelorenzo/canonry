/**
 * Where the keyboard goes when the conversation folds back into the bar (LOR-2256): to what had
 * it before the bar opened, and else into the bar. On touch that is the send button, since
 * focusing the field opens a phone's keyboard.
 */
export function focusAfterFold<Element extends { isConnected: boolean }>({
	opener,
	inBar,
	field,
	send,
	touch
}: {
	opener: Element | null;
	inBar: (element: Element) => boolean;
	field: Element | null;
	send: Element | null;
	touch: boolean;
}): Element | null {
	if (opener?.isConnected && !inBar(opener)) return opener;
	return touch ? send : field;
}

/** An entry or a rules page, which is what an answer's names, sources and cards open. */
export function isReadingRoute(routeId: string | null): boolean {
	return routeId === '/w/[universe]/e/[slug]' || routeId === '/w/[universe]/rules/[id]';
}

/**
 * Whether the grown bar stays grown over the page being opened: a page being read, on a screen
 * with room beside it. On a phone it would cover the page, so it folds, and one tap brings the
 * conversation back. With writing off it only held a search, which has been answered.
 */
export function keepsOpen(routeId: string | null, aiEnabled: boolean, phone: boolean): boolean {
	return aiEnabled && !phone && isReadingRoute(routeId);
}
