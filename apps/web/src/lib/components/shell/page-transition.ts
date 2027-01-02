/**
 * Moving between pages says where you went (LV1): a page further down the rail rises from
 * below and one further up drops from above, a page inside the one you are on comes from the
 * right and going back to it from the left. The browser's View Transitions draw it, on the
 * motion tokens (`routes/layout.css`); without them, or under reduced motion, the page just
 * changes. Nothing waits for it: the navigation has already loaded when it starts, and a
 * second one skips it.
 *
 * `main` is the shell's own scroller and outlives the pages in it, so a page arrived at from a
 * link starts at its top: the scroll is put back before the new page is drawn, after the old
 * one's picture is taken. Back restores the position the page was left at (the root layout's
 * `snapshot`).
 */
import { onNavigate } from '$app/navigation';

export type NavDirection = 'up' | 'down' | 'deeper' | 'back';

/** The sections of a world in the rail's order; `''` is its overview. */
const SECTIONS = ['proposals', '', 'entries', 'map', 'sessions', 'players', 'settings'];

/** The sections that are pages of another one in the rail. */
const PAGE_OF: Record<string, string> = { e: 'entries', rules: 'entries', table: 'sessions' };

/** Where a path stands in the rail: an entry belongs to the entries, the desk to the sessions,
 * anything else unknown comes after the last section. */
function position(path: string): number {
	const [, root, , section = ''] = path.split('/');
	if (root !== 'w') return 0;
	const index = SECTIONS.indexOf(PAGE_OF[section] ?? section);
	return index === -1 ? SECTIONS.length : index;
}

export function navDirection(from: string, to: string, delta = 0): NavDirection {
	if (delta < 0) return 'back';
	// Following a name from one entry to another goes further in (LOR-2237).
	const entry = /^\/w\/[^/]+\/e\/[^/]+$/;
	if (entry.test(from) && entry.test(to)) return 'deeper';
	const [a, b] = [position(from), position(to)];
	// The overview holds every page of its world, so going to it or from it reads by the
	// rail's order rather than by nesting.
	const world = /^\/w\/[^/]+$/;
	if (!world.test(from) && to.startsWith(`${from}/`)) return 'deeper';
	if (!world.test(to) && from.startsWith(`${to}/`)) return 'back';
	if (a === b) return from.length < to.length ? 'deeper' : 'back';
	return b < a ? 'up' : 'down';
}

/** What lies over the page. Naming the page lifts its picture above everything left in the
 * page's own, so a transition under one of these would flash the page over it. */
const OVERLAYS = '[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]';

/** Whether a navigation arrives at another page by going forward, which is when the page
 * starts at its top. A filter in the query string is the same page, a hash names its place, and
 * Back and Forward restore theirs. */
export function startsAtTop(navigation: {
	type: string;
	from: { url: URL } | null;
	to: { url: URL } | null;
}): boolean {
	const { type, from, to } = navigation;
	if (!to || type === 'popstate' || to.url.hash) return false;
	return from?.url.pathname !== to.url.pathname;
}

/** Call once, while the shell is set up. */
export function transitionPages(): void {
	let running: ViewTransition | null = null;
	onNavigate((navigation) => {
		const { from, to } = navigation;
		const reset = () => {
			if (startsAtTop(navigation)) document.getElementById('main')?.scrollTo(0, 0);
		};
		const animated =
			!!document.startViewTransition &&
			!!from &&
			!!to &&
			// A filter or a tab in the query string is the same page.
			from.url.pathname !== to.url.pathname &&
			!matchMedia('(prefers-reduced-motion: reduce)').matches &&
			!document.querySelector(OVERLAYS);
		if (!animated) {
			reset();
			return;
		}

		const root = document.documentElement;
		root.dataset.nav = navDirection(
			from.url.pathname,
			to.url.pathname,
			navigation.type === 'popstate' ? navigation.delta : 0
		);
		return new Promise<void>((resolve) => {
			const transition = document.startViewTransition(async () => {
				reset();
				resolve();
				await navigation.complete;
			});
			running = transition;
			// A hidden document or a newer navigation skips it, which is not a failure.
			transition.ready.catch(() => {});
			transition.finished
				.finally(() => {
					if (running === transition) delete root.dataset.nav;
				})
				.catch(() => {});
		});
	});
}
