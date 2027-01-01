/** LOR-2256: what the one field finds in the text. Real Postgres. */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, inArray, type Db } from '@canonry/db';
import { entity, universe, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

let db: Db;
const owner = `text-gm-${randomUUID()}`;
const slug = `text-ui-${randomUUID()}`;
const worlds: string[] = [];

beforeAll(async () => {
	db = createDb(DATABASE_URL, { max: 2 });
	await db.insert(user).values({ id: owner, name: owner, email: `${owner}@canonry.invalid` });
	const [world] = await db
		.insert(universe)
		.values({ ownerUserId: owner, name: 'Text', slug, kind: 'homebrew' })
		.returning();
	worlds.push(world!.id);
	await db.insert(entity).values({
		universeId: world!.id,
		kindId: '00000000-0000-4000-8000-000000000102',
		name: 'Brumaferro',
		slug: 'brumaferro',
		body: 'Una città su palafitte. Qui comincia ogni storia.'
	});
});

afterAll(async () => {
	await db.delete(universe).where(inArray(universe.id, worlds));
	await db.delete(user).where(inArray(user.id, [owner]));
	await closeDb(db);
});

async function found(q: string) {
	const response = (await GET({
		params: { universe: slug },
		url: new URL(`http://localhost/w/${slug}/palette-search?text&q=${encodeURIComponent(q)}`),
		locals: { user: { id: owner }, locale: 'it' }
	} as never)) as Response;
	return ((await response.json()) as { found: unknown[] }).found;
}

describe('the text of a world, searched', () => {
	it('is found without the accents it is written with, and with them', async () => {
		const hit = { slug: 'brumaferro', sentence: 'Una città su palafitte.', starts: true };
		expect(await found('citta')).toMatchObject([hit]);
		expect(await found('CITTÀ')).toMatchObject([hit]);
	});

	it('says when the words stand only inside others', async () => {
		expect(await found('tor')).toMatchObject([{ slug: 'brumaferro', starts: false }]);
	});
});
