/** LOR-2286: the conversations of a world, read, renamed and deleted by their own account and
 * nobody else. Real Postgres. */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, inArray, keepAnswer, type Db } from '@canonry/db';
import { universe, user } from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DELETE, GET as read, PATCH } from './[id]/+server.js';
import { GET as list } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

let db: Db;
const owner = `talk-gm-${randomUUID()}`;
const stranger = `talk-other-${randomUUID()}`;
const slug = `talk-${randomUUID()}`;
const id = randomUUID();
const worlds: string[] = [];

beforeAll(async () => {
	db = createDb(DATABASE_URL, { max: 2 });
	await db
		.insert(user)
		.values(
			[owner, stranger].map((each) => ({ id: each, name: each, email: `${each}@x.invalid` }))
		);
	const [world] = await db
		.insert(universe)
		.values({ ownerUserId: owner, name: 'Talk', slug, kind: 'homebrew' })
		.returning();
	worlds.push(world!.id);
	await keepAnswer(db, {
		universeId: world!.id,
		keptBy: owner,
		question: 'Who keeps the lighthouse?',
		answer: 'Nobody has said.',
		detailLevel: 'normal',
		locale: 'en',
		askedFromPath: `/w/${slug}`,
		conversationId: id,
		sources: []
	});
});

afterAll(async () => {
	await db.delete(universe).where(inArray(universe.id, worlds));
	await db.delete(user).where(inArray(user.id, [owner, stranger]));
	await closeDb(db);
});

const event = (userId: string, init?: RequestInit, search = '') =>
	({
		params: { universe: slug, id },
		url: new URL(`http://localhost/w/${slug}/ask/conversations${search}`),
		request: new Request('http://localhost', init),
		locals: { user: { id: userId }, locale: 'en' }
	}) as never;

const patch = (name: string | null) => ({ method: 'PATCH', body: JSON.stringify({ name }) });
const json = async (response: Response | Promise<Response>) => (await response).json();

async function statusOf(run: () => unknown): Promise<number> {
	try {
		return ((await run()) as Response).status;
	} catch (thrown) {
		if (isHttpError(thrown)) return thrown.status;
		throw thrown;
	}
}

describe('the conversations of a world', () => {
	it('are listed by what names them, and renamed', async () => {
		expect(await json(list(event(owner)))).toMatchObject({
			conversations: [{ id, name: 'Who keeps the lighthouse', named: false }]
		});
		expect(await statusOf(() => PATCH(event(owner, patch('  The keeper  '))))).toBe(204);
		expect(await json(list(event(owner)))).toMatchObject({
			conversations: [{ name: 'The keeper', named: true }]
		});
		expect(await statusOf(() => PATCH(event(owner, patch('   '))))).toBe(400);
	});

	it('are found by the name they are listed under', async () => {
		const found = (words: string) =>
			json(list(event(owner, undefined, `?q=${encodeURIComponent(words)}`)));
		expect(await found('the keeper')).toMatchObject({ conversations: [{ id }] });
		expect(await found('lighthouse')).toMatchObject({ conversations: [{ id }] });
		expect(await found('dragon')).toEqual({ conversations: [] });
	});

	it('give a stranger the same 404 on each, and stay as they were', async () => {
		for (const run of [
			() => list(event(stranger)),
			() => read(event(stranger)),
			() => PATCH(event(stranger, patch('Mine'))),
			() => DELETE(event(stranger))
		]) {
			expect(await statusOf(run)).toBe(404);
		}
		expect(await statusOf(() => read(event(owner)))).toBe(200);
	});

	it('are deleted whole', async () => {
		expect(await statusOf(() => DELETE(event(owner)))).toBe(204);
		expect(await statusOf(() => read(event(owner)))).toBe(404);
		expect(await json(list(event(owner)))).toEqual({ conversations: [] });
	});
});
