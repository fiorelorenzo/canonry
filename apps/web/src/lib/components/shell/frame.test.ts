/**
 * LOR-2266, the still frame, rendered through `AppShell`: where you are stays painted on a
 * page inside a place, the rail's width is the GM's choice or the screen's, the pages without
 * a world keep the phone's frame, and the auth pages carry no shell at all.
 */
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';

const world = {
	id: 'u',
	name: 'Valdoria',
	slug: 'valdoria',
	kind: 'homebrew',
	baseUniverseName: null,
	entityCount: 3
};
const data = (extra: Record<string, unknown>) => ({
	user: { id: 'gm', name: 'GM', email: 'gm@canonry.invalid' },
	locale: 'en',
	universes: [world],
	shellQuota: null,
	railChoice: null,
	...extra
});
const page = vi.hoisted(() => ({
	data: {} as Record<string, unknown>,
	route: { id: '' },
	url: new URL('http://canonry.invalid/'),
	params: {} as Record<string, string>
}));
vi.mock('$app/state', () => ({ page, navigating: { to: null } }));

const { default: AppShell } = await import('./AppShell.svelte');

function shellAt(routeId: string, path: string, extra: Record<string, unknown>): string {
	page.route.id = routeId;
	page.url = new URL(`http://canonry.invalid${path}`);
	page.data = data(extra);
	return render(AppShell, {
		props: { children: createRawSnippet(() => ({ render: () => '<p>the page</p>' })) }
	}).body;
}

const inWorld = {
	current: world,
	universeSlug: 'valdoria',
	navCounts: { entries: 3, proposals: 0 }
};
const link = (body: string, href: string) =>
	body.match(new RegExp(`<a [^>]*href="[^"]*${href}"[^>]*>`, 'g')) ?? [];

describe('where you are', () => {
	it('keeps the account menu marked on the world’s settings, and Entries on an entry', () => {
		const settings = shellAt('/w/[universe]/settings/kinds', '/w/valdoria/settings/kinds', {
			...inWorld
		});
		const menu = settings.match(/<button [^>]*aria-label="[^"]*GM[^"]*"[^>]*>/)?.[0];
		expect(menu).toContain('aria-current="true"');

		const entry = shellAt('/w/[universe]/e/[slug]', '/w/valdoria/e/aldric', inWorld);
		const [rail, bar] = link(entry, 'w/valdoria/entries');
		expect(rail).toContain('aria-current="true"');
		expect(bar).toContain('aria-current="true"');
	});

	it('calls only the page on screen the current page', () => {
		const body = shellAt('/w/[universe]/entries', '/w/valdoria/entries', inWorld);
		expect(link(body, 'w/valdoria/entries')[0]).toContain('aria-current="page"');
	});
});

describe('what waits and what is played (LOR-2287)', () => {
	const count = (body: string, needle: string) => body.split(needle).length - 1;

	it('says the queue’s number once in the rail, and not at all where the page says it', () => {
		const waiting = { ...inWorld, navCounts: { entries: 3, proposals: 12 } };
		const rail = (body: string) => body.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
		const voci = rail(shellAt('/w/[universe]/entries', '/w/valdoria/entries', waiting));
		expect(count(voci.replace(/<[^>]*>/g, ' '), '12')).toBe(1);
		const home = rail(shellAt('/w/[universe]', '/w/valdoria', waiting));
		expect(home).toContain('w/valdoria/proposals');
		expect(count(home.replace(/<[^>]*>/g, ' '), '12')).toBe(0);
	});

	it('lists what waits only while something does', () => {
		const body = shellAt('/w/[universe]/entries', '/w/valdoria/entries', inWorld);
		expect(body.match(/<aside[\s\S]*?<\/aside>/)?.[0]).not.toContain('w/valdoria/proposals');
	});

	it('marks the session being played once in the rail and once on the phone’s bar', () => {
		const body = shellAt('/w/[universe]/entries', '/w/valdoria/entries', {
			...inWorld,
			live: { runningSince: new Date(Date.now() - 60_000).toISOString(), recents: [] }
		});
		expect(count(body, 'data-running')).toBe(2);
		expect(count(body.match(/<aside[\s\S]*?<\/aside>/)![0], 'data-running')).toBe(1);
	});
});

describe('the rail’s width', () => {
	it('is left to the screen until the GM chooses, on an entry as anywhere', () => {
		const body = shellAt('/w/[universe]/e/[slug]', '/w/valdoria/e/aldric', inWorld);
		expect(body).toMatch(/id="app-rail" data-rail="auto"/);
	});

	it('is the GM’s choice once made', () => {
		const body = shellAt('/w/[universe]/table', '/w/valdoria/table', {
			...inWorld,
			railChoice: 'open'
		});
		expect(body).toMatch(/id="app-rail" data-rail="open"/);
	});
});

describe('the frame without a world', () => {
	it('gives the account the same phone bar, with no menu button in the header', () => {
		const body = shellAt('/settings/billing', '/settings/billing', {});
		const bar = body.match(/<nav data-nav-bar[\s\S]*?<\/nav>/)?.[0] ?? '';
		expect(bar).toMatch(/href="[^"]*settings\/account"[^>]*aria-current="true"/);
		expect(bar).toContain('More');
		expect(body.match(/<header[\s\S]*?<\/header>/)?.[0]).not.toContain('aria-haspopup');
	});

	it('draws no shell round an auth page, signed in or not', () => {
		const body = shellAt('/auth/reset-password', '/auth/reset-password', {});
		expect(body).toContain('the page');
		expect(body).not.toContain('app-rail');
		expect(body).not.toContain('data-nav-bar');
	});
});
