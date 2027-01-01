/**
 * LOR-1796: no single tap on the table screen shows a secret. Renders the screen and its shell
 * on the server as a GM would get them, takes every link in the HTML, and follows each: a link
 * that stays at the table is loaded and rendered, and nothing secret may be in either; a link
 * that leaves is one the screen asks about first, and no link opens the full entry page.
 */
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { entity, SHIPPED_ENTITY_KIND_ID, universe, user } from '@canonry/db/schema';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import AppShell from '#lib/components/shell/AppShell.svelte';
import TableEntryView from '#lib/components/table/TableEntry.svelte';
import { leavesTable } from '#lib/table-view.ts';
import { load } from './+layout.server.js';
import TablePage from './+page.svelte';
import { POST } from './context/+server.js';
import { load as loadEntry } from './e/[slug]/+page.server.js';
import { GET as showSecrets } from './e/[slug]/secrets/+server.js';
import { KEPT, OPEN, screenWorld } from './screen-world.js';
import type { PageServerData } from './e/[slug]/$types';

const shell = vi.hoisted(() => ({ page: {} as Record<string, unknown> }));
vi.mock('$app/state', () => ({ page: shell.page, navigating: { to: null } }));

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

/** Secret sentences and the GM-only entry's text. An entry's own name is not one: a view is
 * allowed to name the entry it is about. */
const SECRET_TEXT = ['poisoned', 'act two', 'takes silver', 'cellar', 'patron is in debt'];

const hrefs = (html: string): string[] =>
	[...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)].map((match) => match[1]!);

describe('every link of the table screen', () => {
	let db: Db;
	let userId: string;
	let slug: string;
	let universeId: string;
	let ids: Record<string, string>;
	let sceneId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		({ userId, slug, universeId, ids, sceneId } = await screenWorld(db));
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	const event = (params: Record<string, string> = {}) => ({
		request: new Request('http://localhost/w/x/table/context', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				placeEntityId: ids.rat,
				sessionEntityId: null,
				workNodeId: sceneId
			})
		}),
		params: { universe: slug, ...params },
		locals: { user: { id: userId }, locale: 'en' as const }
	});

	const rootData = () => {
		const current = {
			id: universeId,
			name: 'Off screen',
			slug,
			kind: 'homebrew' as const,
			baseUniverseName: null,
			entityCount: 12
		};
		return {
			user: { id: userId, name: 'GM', email: 'gm@canonry.invalid' },
			locale: 'en' as const,
			universes: [current],
			current,
			universeSlug: slug,
			universeName: current.name,
			navCounts: { entries: 12, proposals: 2 },
			loremaster: { aiEnabled: true, savePlanRunning: false },
			shellQuota: null,
			railChoice: null,
			tableTheme: 'dark' as const,
			setupItems: [],
			failedKeys: [],
			membershipRole: 'owner' as const,
			askCredits: 0,
			kinds: []
		};
	};

	/** The page as the server renders it, shell and all. */
	async function tableScreen() {
		await POST(event() as unknown as Parameters<typeof POST>[0]);
		const loaded = await load(event() as unknown as Parameters<typeof load>[0]);
		const data = { ...rootData(), ...(loaded as object) };
		Object.assign(shell.page, {
			data,
			route: { id: '/w/[universe]/table' },
			url: new URL(`http://canonry.invalid/w/${slug}/table`),
			params: { universe: slug }
		});
		const page = render(TablePage, { props: { data: data as never } });
		const frame = render(AppShell, {
			props: { children: createRawSnippet(() => ({ render: () => '<p></p>' })) }
		});
		return { data, html: page.body + frame.body };
	}

	async function entryView(entry: string) {
		const loaded = await loadEntry(
			event({ slug: entry }) as unknown as Parameters<typeof loadEntry>[0]
		);
		const { entry: view } = loaded as PageServerData;
		const { body } = render(TableEntryView, {
			props: { entry: view, universeSlug: slug, universeName: 'Off screen', locale: 'en' }
		});
		return { view, html: body, response: JSON.stringify(view) + body };
	}

	it('shows no secret on the screen or behind any link that does not ask first', async () => {
		const screen = await tableScreen();
		for (const word of KEPT) expect(screen.html).not.toContain(word);

		const at = (href: string) => new URL(href, `http://canonry.invalid/w/${slug}/table`);
		const fullPage = new RegExp(`^/w/${slug}/e/`);
		const found = hrefs(screen.html).map(at);
		// The rows are there to be walked, and so is the way out of the table.
		expect(found.length).toBeGreaterThan(5);
		// No name on the screen opens the full page of an entry.
		for (const url of found) expect(url.pathname).not.toMatch(fullPage);

		const queue = [...found];
		const walked = new Set<string>();
		const entries = new Set<string>();
		let asked = 0;
		while (queue.length > 0) {
			const url = queue.shift()!;
			const next = url.pathname;
			if (walked.has(next + url.search)) continue;
			walked.add(next + url.search);
			// From a view the full page is reached only to write, by the button that says so.
			if (fullPage.test(next)) expect(url.search).toBe('?write');
			if (leavesTable(next, `/w/${slug}/table`, true)) {
				asked++;
				continue;
			}
			if (next === `/w/${slug}/table`) continue;
			const entry = next.match(new RegExp(`^/w/${slug}/table/e/([^/]+)$`))?.[1];
			expect(entry, `a link at the table that nothing here follows: ${next}`).toBeDefined();
			const view = await entryView(entry!);
			for (const word of SECRET_TEXT) expect(view.response).not.toContain(word);
			entries.add(entry!);
			// Writing is the one way out of a view, and it says so.
			queue.push(...hrefs(view.html).map(at));
		}
		expect(asked).toBeGreaterThan(0);
		expect([...entries]).toEqual(expect.arrayContaining(['aldric', 'sennah', 'cultist']));
	});

	it('leaves out of an entry what the screen may not say, and counts it', async () => {
		await tableScreen();
		const { view, html } = await entryView('aldric');

		expect(view.body).toContain(OPEN);
		for (const word of KEPT) expect(JSON.stringify(view.links)).not.toContain(word);
		const said = view.links.map((line) => ('other' in line ? line.other : line.value));
		expect(said.sort()).toEqual([OPEN, 'Gilded Rat', 'The Lantern'].sort());
		expect(html).toContain('Secrets are not shown.');
		expect(html).toContain('Show secrets');
		expect(html).toContain(`href="/w/${slug}/table/e/sennah"`);
	});

	it('adds the rest only when asked, for that entry', async () => {
		await tableScreen();
		const response = await showSecrets(
			event({ slug: 'aldric' }) as unknown as Parameters<typeof showSecrets>[0]
		);
		const secrets = JSON.stringify(await response.json());

		for (const word of ['poisoned', 'act two', 'takes silver', 'The Knives', 'Bram']) {
			expect(secrets).toContain(word);
		}
		expect(secrets).not.toContain('cellar');
		// Two fenced blocks, and the links the view leaves out: kept, unanswered or secret.
		expect(JSON.parse(secrets)).toMatchObject({ hidden: 2 + 7 });
	});

	// A screen the players see must not tell which entries keep something.
	it('draws an entry that hides something and one that hides nothing the same way', async () => {
		const open = 'The door is old.';
		await db.insert(entity).values(
			[
				['plain', open],
				['fenced', `${open}\n\n:::secret\nIt opens onto the vault.\n:::`]
			].map(([key, body]) => ({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: key!,
				slug: key!,
				body: body!
			}))
		);
		const drawn = async (key: string) => {
			const { view, html } = await entryView(key);
			return [JSON.stringify(view), html].map((text) => text.replaceAll(key, 'ENTRY'));
		};

		expect(await drawn('fenced')).toEqual(await drawn('plain'));
	});

	it('says nothing of a GM-only entry but its name', async () => {
		await tableScreen();
		const { view } = await entryView('cultist');

		expect(view).toMatchObject({ name: 'Cultist', onlyYou: true, body: '', links: [] });
	});

	it('asks before leaving only while an evening runs (LOR-2253)', () => {
		const table = `/w/${slug}/table`;
		expect(leavesTable(`/w/${slug}/campaign`, table, true)).toBe(true);
		expect(leavesTable(`/w/${slug}/campaign`, table, false)).toBe(false);
	});
});
