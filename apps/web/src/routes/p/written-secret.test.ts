/**
 * LOR-2288, guardrail 6: a sentence written as a secret ("SEGRETO: ..."), with no block around
 * it, is one. Every way a player, or a screen players see, reads an entry is asked here, and none
 * says it; the GM's text stays as written.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	revealEntityLive,
	revealOffer,
	tapChoice,
	tapOffer,
	type Db
} from '@canonry/db';
import { SHIPPED_ENTITY_KIND_ID, entity, universe, user } from '@canonry/db/schema';
import { playerAddress } from '@canonry/lang';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { coveredWorld } from '#lib/desk/covered.ts';
import { mentionPreviewExcerpt } from '#lib/markdown.ts';
import { previewReveal } from '#lib/server/reveal.ts';
import { deskWorld } from '../w/[universe]/table/_server/world.js';
import { load as loadLayout } from './[universe]/+layout.server.js';
import { load as loadIndex } from './[universe]/+page.server.js';
import { load as loadEntity } from './[universe]/[slug]/+page.server.js';
import { GET as getPreview } from './[universe]/preview/[slug]/+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const SECRET = 'il cuoco avvelena i soldati del duca';
const OPEN = 'La cucina è sempre piena di fumo.';
const BODY = `SEGRETO: ${SECRET}.\n\n${OPEN}`;

describe('a sentence written as a secret', () => {
	let db: Db;
	let world: { id: string; slug: string; ownerUserId: string };
	let entry: { id: string; slug: string };
	let address: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const userId = `written-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({ id: userId, name: 'Written', email: `${userId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Written', slug: userId, kind: 'homebrew' })
			.returning();
		world = row!;
		const [made] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'La Cucina',
				slug: `cucina-${randomUUID().slice(0, 8)}`,
				body: BODY
			})
			.returning();
		entry = made!;
		address = playerAddress('La Cucina', entry.id);
		// A whole reveal, which copies the text as it is written.
		await revealEntityLive(db, { universeId: world.id, entityId: entry.id });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, world.id));
		await db.delete(user).where(eq(user.id, world.ownerUserId));
		await closeDb(db);
	});

	const says = (payload: unknown) => JSON.stringify(payload).includes('avvelena');

	async function players() {
		const layout = await loadLayout({
			params: { universe: world.slug }
		} as Parameters<typeof loadLayout>[0]);
		return { ...(layout as object), locale: 'en' as const };
	}

	it('is on no page, list or hover card of the players’ wiki', async () => {
		const parent = async () => await players();
		const page = await loadEntity({
			params: { universe: world.slug, slug: address },
			parent
		} as unknown as Parameters<typeof loadEntity>[0]);
		const index = await loadIndex({
			params: { universe: world.slug },
			url: new URL('http://localhost/p'),
			parent
		} as unknown as Parameters<typeof loadIndex>[0]);
		const hover = await getPreview({
			params: { universe: world.slug, slug: address },
			locals: { locale: 'en' },
			url: new URL('http://localhost/p')
		} as unknown as Parameters<typeof getPreview>[0]);

		expect(JSON.stringify(page)).toContain(OPEN);
		expect(says(page)).toBe(false);
		expect(says(index)).toBe(false);
		expect(says(await hover.json())).toBe(false);
		expect(mentionPreviewExcerpt(BODY)).not.toContain('avvelena');
	});

	it('is not on a covered desk', async () => {
		const desk = await deskWorld(db, world.id, { atSession: null, locale: 'it' });
		expect(says(desk)).toBe(true);
		expect(says(coveredWorld(desk))).toBe(false);
		expect(says(desk.entries.map((one) => one.playersText))).toBe(false);
	});

	it('is offered by no reveal, and shown to the GM as theirs alone', async () => {
		const offer = (await revealOffer(db, world.id, entry.id))!;
		expect(
			offer.parts.find((part) => part.kind === 'sentence' && part.text.includes('avvelena'))
		).toMatchObject({ fence: 'secret', known: false });
		const tap = (await tapOffer(db, world.id, entry.id))!;
		expect(tapChoice(tap, { pictures: true, marked: true }).sentences).toEqual([]);
		const preview = await previewReveal(
			db,
			{
				universeId: world.id,
				entityId: entry.id,
				sessionEntityId: null,
				confirmedBy: world.ownerUserId,
				...tapChoice(tap, { pictures: true, marked: true })
			},
			{ universeSlug: world.slug, entitySlug: entry.slug },
			'it'
		);
		expect(says(preview.preview.view)).toBe(false);
		const [row] = await db.select().from(entity).where(eq(entity.id, entry.id));
		expect(row!.body).toBe(BODY);
	});
});
