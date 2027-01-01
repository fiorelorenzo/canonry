/**
 * LOR-1682: the rail's open or closed is the account's, so it follows the GM to another
 * browser. The cookie stays what a browser says until the account has a choice.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { load } from '../../+layout.server.js';
import { POST } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

let db: Db;
const id = `rail-${randomUUID()}`;

beforeAll(async () => {
	db = createDb(DATABASE_URL);
	await db.insert(user).values({ id, name: 'GM', email: `${id}@canonry.invalid` });
});

afterAll(async () => {
	await db.delete(user).where(eq(user.id, id));
	await closeDb(db);
});

/** What the shell is told about the rail on a browser holding `cookie`. */
async function told(cookie: string | undefined, userId: string | null = id) {
	const data = (await load({
		depends: () => {},
		cookies: { get: (name: string) => (name === 'canonry_rail' ? cookie : undefined) },
		locals: { locale: 'en', user: userId ? { id: userId, name: 'GM', email: '' } : null },
		url: new URL('http://canonry.invalid/')
	} as unknown as Parameters<typeof load>[0])) as { railChoice: string | null };
	return data.railChoice;
}

async function choose(choice: string, userId: string | null = id) {
	try {
		const response = await POST({
			request: new Request('http://canonry.invalid/settings/rail', {
				method: 'POST',
				body: new URLSearchParams({ choice })
			}),
			locals: { locale: 'en', user: userId ? { id: userId } : null }
		} as unknown as Parameters<typeof POST>[0]);
		return response.status;
	} catch (err) {
		return (err as { status: number }).status;
	}
}

describe("the rail's choice (LOR-1682)", () => {
	it("is the browser's until the account has one", async () => {
		expect(await told(undefined)).toBeNull();
		expect(await told('closed')).toBe('closed');
	});

	it('is kept on the account and wins over another browser', async () => {
		expect(await choose('closed')).toBe(204);
		expect(await told(undefined)).toBe('closed');
		expect(await told('open')).toBe('closed');
		expect(await choose('open')).toBe(204);
		expect(await told('closed')).toBe('open');
	});

	it('refuses anybody signed out and any other word', async () => {
		expect(await choose('closed', null)).toBe(401);
		expect(await choose('wide')).toBe(400);
		expect(await told(undefined)).toBe('open');
		expect(await told('closed', null)).toBe('closed');
	});
});
