/**
 * LOR-1597: what the list and its preview say about an entry that holds text the players
 * never see. The words stay out, and the preview says there is such a block, so nothing a GM
 * reads there beside "the players know it" is something they do not.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	listEntityKindsForUniverse,
	revealEntityLive,
	type Db
} from '@canonry/db';
import { entity, universe, user, SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import { toKindViews } from '#lib/kinds.ts';
import { load } from './+page.server.js';
import EntryList from './+page.svelte';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const t = messages('en').universe.index.entries;

describe('/w/[universe]/entries: an entry that holds secrets', () => {
	let db: Db;
	let ownerId: string;
	let universeId: string;
	let slug: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		ownerId = `list-${randomUUID().slice(0, 8)}`;
		await db
			.insert(user)
			.values({ id: ownerId, name: 'List Owner', email: `${ownerId}@example.test` });
		slug = `list-${randomUUID().slice(0, 8)}`;
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'List World', slug, kind: 'homebrew' })
			.returning();
		universeId = row!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	async function add(name: string, kindId: string, body = '') {
		const [row] = await db
			.insert(entity)
			.values({ universeId, kindId, name, slug: name.toLowerCase().replace(/ /g, '-'), body })
			.returning();
		return row!;
	}

	it('leaves the secret and the note out and says the entry holds them', async () => {
		const session = await add('Session one', SHIPPED_ENTITY_KIND_ID.session);
		const inn = await add(
			'The Gilded Rat',
			SHIPPED_ENTITY_KIND_ID.place,
			// Long enough that the blocks sit past any opening a preview would be cut from.
			`An inn.\n\n:::secret\nSennah pays the Ledger.\n:::\n\n${'It has two rooms. '.repeat(120)}\n\n:::gmnote\nRun her slowly.\n:::`
		);
		await revealEntityLive(db, { universeId, entityId: inn.id, sessionEntityId: session.id });

		const views = toKindViews(await listEntityKindsForUniverse(db, universeId));
		const current = { id: universeId, slug, name: 'List World' };
		const loaded = await load({
			parent: async () => ({ current, kinds: views }),
			url: new URL(`http://localhost/w/${slug}/entries?type=place`),
			locals: { user: { id: ownerId }, locale: 'en' }
		} as never);
		const body = render(EntryList, {
			props: { data: { ...(loaded as object), locale: 'en', current } } as never
		}).body;

		expect(body).toContain('The players know it');
		expect(body).toContain('An inn. It has two rooms.');
		expect(body).not.toContain('Sennah pays');
		expect(body).not.toContain('Run her slowly');
		expect(body).toContain(t.preview.holdsBoth);
	});
});
