/**
 * LOR-1605: the history of an entry. Each version says who wrote it, two can be compared, and one
 * brought back is a new version: nothing is removed or changed, accepted text stays marked, and
 * players keep what they read.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, publicEntityBySlug, revealEntityLive, type Db } from '@canonry/db';
import { playerAddress } from '@canonry/lang';
import { entity, revision, universe, user, SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, load } from './+page.server.js';
import type { PageData } from './$types';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const FIRST = 'Aldric is a [[captain]].';
const DRAFTED = 'Aldric is a captain. He counts exits.';
const NOW = 'Aldric was dismissed. He counts exits.';

describe('the history of an entry (LOR-1605)', () => {
	let db: Db;
	const gm = `history-${randomUUID()}`;
	let universeId: string;
	let universeSlug: string;
	let entry: { id: string; slug: string };

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		await db.insert(user).values({ id: gm, name: 'Lorenzo', email: `${gm}@example.test` });
		universeSlug = `history-${randomUUID().slice(0, 8)}`;
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: gm, name: 'History', slug: universeSlug, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric',
				slug: `aldric-${randomUUID().slice(0, 8)}`,
				body: NOW,
				aliases: [{ text: 'The Captain', language: 'en' }]
			})
			.returning();
		entry = row!;
		const versions = [
			{ authorKind: 'human', authorUserId: gm, body: FIRST, aliases: [] },
			{ authorKind: 'ai_accepted', authorUserId: null, body: DRAFTED, aliases: [] },
			{ authorKind: 'human', authorUserId: gm, body: NOW, aliases: row!.aliases }
		] as const;
		for (const [index, version] of versions.entries()) {
			await db.insert(revision).values({
				universeId,
				entityId: entry.id,
				name: 'Aldric',
				...version,
				aliases: [...version.aliases],
				createdAt: new Date(Date.UTC(2026, 0, index + 1))
			});
		}
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, gm));
		await closeDb(db);
	});

	const locals = () => ({ user: { id: gm }, locale: 'en' }) as App.Locals;
	const open = async (query = '') =>
		(await load({
			params: { universe: universeSlug, slug: entry.slug },
			locals: locals(),
			url: new URL(`http://canonry.test/history${query}`)
		} as never)) as PageData;
	const restore = (version: string, latest: string, aliases = false) => {
		const data = new FormData();
		data.set('version', version);
		data.set('latest', latest);
		if (aliases) data.set('aliases', 'on');
		return actions.restore!({
			params: { universe: universeSlug, slug: entry.slug },
			locals: locals(),
			request: new Request('http://canonry.test', { method: 'POST', body: data })
		} as never);
	};
	const stored = () => db.select().from(revision).where(eq(revision.entityId, entry.id));

	it('numbers the versions, says who wrote each and compares the last two', async () => {
		const page = await open();

		expect(page.versions.map((v) => [v.n, v.authorKind, v.authorName, v.isCurrent])).toEqual([
			[3, 'human', 'Lorenzo', true],
			[2, 'ai_accepted', null, false],
			[1, 'human', 'Lorenzo', false]
		]);
		expect(page.compare).toMatchObject({ from: 2, to: 3, aliases: ['', 'The Captain'] });
		const added = page.compare!.diff.rows.flatMap((row) =>
			row.kind === 'added' ? [row.text] : []
		);
		expect(added).toEqual(['Aldric was dismissed.']);
	});

	it('compares any two, and falls back on a number that is no version', async () => {
		const early = (await open('?from=1&to=2')).compare;
		expect(early).toMatchObject({ from: 1, to: 2, aliases: null });
		expect(JSON.stringify(early!.diff)).not.toContain('[[');
		expect((await open('?from=9&to=x')).compare).toMatchObject({ from: 2, to: 3 });
	});

	it('brings a version back as a new one, still marked as accepted text, and removes none', async () => {
		await revealEntityLive(db, { universeId, entityId: entry.id, sessionEntityId: null });
		const before = await stored();
		const page = await open();

		expect(await restore(page.versions[1]!.id, page.latest!)).toEqual({
			restored: { version: 2, as: 4, before: page.latest }
		});

		const after = await stored();
		expect(after).toHaveLength(before.length + 1);
		for (const old of before) expect(after).toContainEqual(old);
		const [row] = await db.select().from(entity).where(eq(entity.id, entry.id));
		// The other names stay as they are unless asked for.
		expect([row!.body, row!.name, row!.aliases]).toEqual([
			DRAFTED,
			'Aldric',
			[{ text: 'The Captain', language: 'en' }]
		]);
		const newest = (await open()).versions[0]!;
		expect([newest.authorKind, newest.authorName, newest.proposalId, newest.sameAs]).toEqual([
			'ai_accepted',
			'Lorenzo',
			null,
			2
		]);
		// Players keep what they read until the GM reveals it again.
		const read = await publicEntityBySlug(db, universeId, playerAddress(entry.name, entry.id));
		expect(read).toMatchObject({ status: 'full', body: NOW });
	});

	it('says what a restore would change, and brings the other names only when asked', async () => {
		const page = await open('?restore=1');
		expect(page.restore).toMatchObject({ n: 1, aliases: ['The Captain', ''] });

		await restore(page.restore!.id, page.latest!, true);

		const [row] = await db.select().from(entity).where(eq(entity.id, entry.id));
		expect([row!.body, row!.aliases]).toEqual([FIRST, []]);
		expect((await open(`?restore=${(await open()).versions[0]!.n}`)).restore).toBeNull();
	});

	it('restores nothing over a version the page did not show', async () => {
		const page = await open();
		const before = await stored();

		expect(await restore(page.versions.at(-1)!.id, page.versions[1]!.id)).toMatchObject({
			status: 409,
			data: { changed: true }
		});
		expect(await restore(randomUUID(), page.latest!)).toMatchObject({ status: 400 });
		expect(await stored()).toEqual(before);
	});

	it('refuses to restore the version the entry already reads as', async () => {
		const page = await open();
		const current = page.versions.find((v) => v.isCurrent)!;
		const before = await stored();

		expect(await restore(current.id, page.latest!)).toMatchObject({ status: 400 });
		expect(await stored()).toEqual(before);
	});

	it('says which versions would put a secret back in the open, and what a restore can spend', async () => {
		const page = await open();
		expect(page.versions.map((v) => v.opensSecret)).not.toContain(true);
		expect(page.savePrice).toBeGreaterThan(0);

		await db
			.update(entity)
			.set({ body: `:::secret\n${FIRST}\n:::` })
			.where(eq(entity.id, entry.id));
		const fenced = await open();
		expect(fenced.versions.find((v) => v.n === 1)!.opensSecret).toBe(true);
		expect(fenced.versions.find((v) => v.n === 3)!.opensSecret).toBe(false);

		await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, universeId));
		expect((await open()).savePrice).toBe(0);
	});
});
