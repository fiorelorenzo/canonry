/**
 * Moving between pages says where you went (LV1): a page further down the rail rises from
 * below and one further up drops from above, a page inside the one you are on comes from the
 * right and going back to it from the left. The browser's View Transitions draw it, on the
 * motion tokens (`routes/layout.css`); without them, or under reduced motion, the page just
 * changes. Nothing waits for it: the navigation has already loaded when it starts, and a
 * second one skips it.
 */
import { onNavigate } from '$app/navigation';

export type NavDirection = 'up' | 'down' | 'deeper' | 'back';

/** The sections of a world in the rail's order; `''` is its overview. */
const SECTIONS = [
	'proposals',
	'',
	'entries',
	'map',
	'rules',
	'campaign',
	'table',
	'players',
	'settings'
];

/** Where a path stands in the rail: an entry belongs to the entries, anything else unknown
 * comes after the last section. */
function position(path: string): number {
	const [, root, , section = ''] = path.split('/');
	if (root !== 'w') return 0;
	const index = SECTIONS.indexOf(section === 'e' ? 'entries' : section);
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

/** Call once, while the shell is set up. */
export function transitionPages(): void {
	let running: ViewTransition | null = null;
	onNavigate((navigation) => {
		const { from, to } = navigation;
		if (!document.startViewTransition || !from || !to) return;
		// A filter or a tab in the query string is the same page.
		if (from.url.pathname === to.url.pathname) return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		if (document.querySelector(OVERLAYS)) return;

		const root = document.documentElement;
		root.dataset.nav = navDirection(
			from.url.pathname,
			to.url.pathname,
			navigation.type === 'popstate' ? navigation.delta : 0
		);
		return new Promise<void>((resolve) => {
			const transition = document.startViewTransition(async () => {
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
