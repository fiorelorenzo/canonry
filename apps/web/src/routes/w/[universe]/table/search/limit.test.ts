/**
 * LOR-1972: the table's search by meaning is free to the GM, so it is bounded per member and in
 * size; the search by name, which costs nothing to anyone, is neither.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { universe, universeMember, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_SEARCH_CHARS } from '#lib/bounds.ts';
import { MEMBER_LIMITS, memberMay } from '#lib/server/member-limit.ts';
import { GET } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

describe('the table search by meaning is bounded (LOR-1972)', () => {
	let db: Db;
	const userId = `table-limit-${randomUUID().slice(0, 8)}`;
	const slug = `${userId}-world`;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 2 });
		await db.insert(user).values({
			id: userId,
			name: 'Table Limit',
			email: `${userId}@canonry.invalid`,
			emailVerified: true
		});
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Limited', slug, kind: 'homebrew' })
			.returning({ id: universe.id });
		await db.insert(universeMember).values({ universeId: row!.id, userId, role: 'owner' });
	});

	afterAll(async () => {
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	async function search(query: string, lane: 'fast' | 'instant') {
		const url = new URL(
			`http://localhost/w/${slug}/table/search?q=${encodeURIComponent(query)}&lane=${lane}`
		);
		const response = await GET({
			url,
			request: new Request(url),
			params: { universe: slug },
			locals: { user: { id: userId }, locale: 'en' }
		} as unknown as Parameters<typeof GET>[0]);
		return (await response.json()) as { unavailableReason?: string };
	}

	it('refuses a query too long, then a member past the limit, and never the search by name', async () => {
		const long = await search('a'.repeat(MAX_SEARCH_CHARS + 1), 'fast');
		expect(long.unavailableReason).toContain('500 characters');

		// All but the last of the minute's searches, counted without the requests.
		for (let i = 1; i < MEMBER_LIMITS.tableSearch; i += 1) memberMay('tableSearch', userId);
		expect((await search('scar', 'fast')).unavailableReason).toBe(
			'nothing indexed yet for this universe'
		);
		expect((await search('scar', 'fast')).unavailableReason).toBe(
			'That is a lot of searching at once. Give it a minute.'
		);
		expect((await search('scar', 'instant')).unavailableReason).toBeUndefined();
	});
});
