/** LOR-2289: one secret sentence given to the players from its entry, and taken back. */
import { stripSecretsForPlayers } from '@canonry/lang';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	EntryHiddenError,
	publicEntityBySlug,
	restoreReveal,
	revealEntityLive,
	revealOffer,
	revealSecret,
	takeBack,
	type Db,
	type PublicFullEntity
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { user } from '../src/schema/auth.js';
import { givenSecret } from '../src/schema/players.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { addressOf } from './player-address.js';

const BODY = 'Sennah keeps the inn.\n\n:::secret\nShe poisoned the captain. She owes Vane.\n:::';

describe('a secret sentence given from the desk', () => {
	let db: Db;
	let userId: string;

	beforeAll(async () => {
		db = testDb();
		userId = unique('secret');
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world(body = BODY, visibility?: 'gm_only') {
		const u = await insertHomebrewUniverse(db);
		const [row] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Sennah',
				slug: unique('e'),
				body,
				visibility
			})
			.returning();
		const ids = { universeId: u.id, entityId: row!.id };
		const offer = async () => (await revealOffer(db, u.id, row!.id))!.secrets;
		return {
			offer,
			give: (asked: string) =>
				revealSecret(db, { ...ids, sessionEntityId: null, asked, confirmedBy: userId }),
			body: async () =>
				(await db.select({ body: entity.body }).from(entity).where(eq(entity.id, row!.id)))[0]!
					.body,
			write: (next: string) => db.update(entity).set({ body: next }).where(eq(entity.id, row!.id)),
			takeBack: async (kind: 'sentence' | 'page') => {
				const key = (await revealOffer(db, u.id, row!.id))!.parts.find(
					(part) => part.kind === 'sentence' && part.text.startsWith('She poisoned')
				)!.key;
				await takeBack(db, {
					...ids,
					userId,
					thing: kind === 'page' ? { kind } : { kind, key }
				});
			},
			revealAll: () => revealEntityLive(db, ids),
			given: () =>
				db
					.select({ text: givenSecret.text, taken: givenSecret.taken })
					.from(givenSecret)
					.where(eq(givenSecret.entityId, row!.id)),
			read: async () => {
				const page = await publicEntityBySlug(db, u.id, addressOf(row!));
				const text = (page as PublicFullEntity | undefined)?.body;
				return text === undefined ? undefined : stripSecretsForPlayers(text);
			}
		};
	}

	it('goes alone, and undo puts the text and their page back', async () => {
		const w = await world();
		const [first] = await w.offer();
		expect(first!.text).toBe('She poisoned the captain.');
		const made = await w.give(first!.asked);
		expect(made.outcome).toBe('revealed');
		expect(await w.read()).toBe('She poisoned the captain.');
		expect(await w.body()).toContain(':::secret\nShe owes Vane.\n:::');
		expect((await w.offer()).map((one) => one.text)).toEqual(['She owes Vane.']);

		expect(made.outcome === 'revealed' && (await restoreReveal(db, made.snapshot))).toBe(true);
		expect(await w.body()).toBe(BODY);
		expect(await w.read()).toBeUndefined();
	});

	it('is refused on a second press, and over a text changed in between', async () => {
		const w = await world();
		const [first] = await w.offer();
		await w.give(first!.asked);
		expect(await w.give(first!.asked)).toEqual({ outcome: 'changed' });

		const other = await world();
		const [shown] = await other.offer();
		await other.write(`${BODY}\n\nMore.`);
		expect(await other.give(shown!.asked)).toEqual({ outcome: 'changed' });
		expect(await other.read()).toBeUndefined();
	});

	it('is not undone over an edit made since', async () => {
		const w = await world();
		const made = await w.give((await w.offer())[0]!.asked);
		const edited = `${await w.body()}\n\nShe left town.`;
		await w.write(edited);
		expect(made.outcome === 'revealed' && (await restoreReveal(db, made.snapshot))).toBe(false);
		expect(await w.body()).toBe(edited);
	});

	it('goes back under a secret when it is taken back from the players', async () => {
		for (const thing of ['sentence', 'page'] as const) {
			const w = await world();
			await w.give((await w.offer())[0]!.asked);
			await w.takeBack(thing);
			expect((await w.offer()).map((one) => one.text)).toContain('She poisoned the captain.');
			await w.revealAll();
			expect(await w.read()).not.toContain('poisoned');
		}
	});

	it('stays marked for the GM where it cannot be put back', async () => {
		const w = await world();
		await w.give((await w.offer())[0]!.asked);
		// Rewritten since: its sentence is no longer one of the text's own.
		await w.write(
			(await w.body()).replace('She poisoned the captain.', 'She poisoned the captain. Twice.')
		);
		await w.write((await w.body()).replace('captain. Twice.', 'captain, twice.'));
		await w.takeBack('page');
		expect(await w.given()).toEqual([{ text: 'She poisoned the captain.', taken: true }]);
	});

	it('is never offered, nor given, of an entry kept to the GM', async () => {
		const w = await world(BODY, 'gm_only');
		expect(await w.offer()).toEqual([]);
		await expect(w.give('x')).rejects.toThrow(EntryHiddenError);
	});
});
