/**
 * LOR-2253: "Arrived now" holds only this evening, and only what still waits or stands. Real
 * routes and queries against Postgres.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	revealEntityLive,
	tapOffer,
	runningSessionContext,
	type Db
} from '@canonry/db';
import {
	entity,
	proposal,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { stripSecretsForPlayers } from '@canonry/lang';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as declare } from './context/+server.js';
import { POST as end } from './end/+server.js';
import { POST as note } from './notes/+server.js';
import { fireMarkAsRevealed, fireNpcHere } from './_server/quick-actions.js';
import { eveningArrivals } from './_server/arrivals.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

describe('what arrived this evening', () => {
	let db: Db;
	let userId: string;
	let universeId: string;
	let slug: string;
	const ids: Record<string, string> = {};

	const call = async (route: typeof declare | typeof end | typeof note, body: unknown) =>
		route({
			params: { universe: slug },
			locals: { user: { id: userId }, locale: 'en' },
			request: new Request('http://localhost/table', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		} as never);

	const move = (place: string) =>
		call(declare, { placeEntityId: ids[place], sessionEntityId: ids.session });

	/** "NPC here" with generation off: the scaffold, filed without a model. */
	const npc = (place: string) =>
		fireNpcHere({
			db,
			universeId,
			userId,
			placeEntityId: ids[place]!,
			placeName: place,
			locale: 'en',
			placeLanguage: null,
			placeBody: '',
			sessionEntityId: ids.session!,
			aiEnabled: false
		} as Parameters<typeof fireNpcHere>[0]);

	const reveal = async (who: string) =>
		fireMarkAsRevealed(
			{ db, universeId, sessionEntityId: ids.session!, locale: 'en' } as Parameters<
				typeof fireMarkAsRevealed
			>[0],
			ids[who]!,
			userId,
			{
				pictures: false,
				marked: false,
				asked: (await tapOffer(db, universeId, ids[who]!))!.asked
			}
		);

	const arrived = async () => {
		const context = await runningSessionContext(db, universeId);
		return eveningArrivals(db, universeId, context!);
	};

	const said = async () =>
		(await arrived()).map((arrival) =>
			arrival.type === 'draft'
				? `draft at ${arrival.draft.place}`
				: arrival.type === 'location'
					? 'location'
					: `${arrival.type} ${arrival.name}`
		);

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		userId = `arrivals-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({ id: userId, name: 'Arrivals', email: `${userId}@example.test` });
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: userId, slug: userId, kind: 'homebrew' })
			.returning();
		universeId = uni!.id;
		slug = uni!.slug;
		await db.insert(universeMember).values({ universeId, userId, role: 'owner' });
		for (const [key, kind, name] of [
			['rat', 'place', 'The Gilded Rat'],
			['cairnmouth', 'place', 'Cairnmouth'],
			['session', 'session', 'Session 2'],
			['sennah', 'character', 'Mother Sennah'],
			['aldric', 'character', 'Aldric Vane'],
			['corvin', 'character', 'Corvin Ashe']
		] as const) {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: `${userId}-${key}`,
					body: 'Text.'
				})
				.returning();
			ids[key] = row!.id;
		}
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	it('forgets the evening that was closed', async () => {
		await move('rat');
		await call(note, { targetEntityId: ids.aldric, note: 'Last week.' });
		await reveal('corvin');
		await call(end, {});
		await move('rat');

		expect(await said()).toEqual([]);
	});

	it('keeps what still stands when the party moves, and drops the place’s drafts', async () => {
		await call(note, { targetEntityId: ids.aldric, note: 'He lied.' });
		await reveal('sennah');
		await npc('rat');
		expect(await said()).toEqual(['draft at rat', 'reveal Mother Sennah', 'note Aldric Vane']);

		await move('cairnmouth');

		expect(await said()).toEqual(['reveal Mother Sennah', 'note Aldric Vane']);
	});

	it('drops a draft once decided and a reveal once taken back', async () => {
		await npc('cairnmouth');
		const [draft] = (await arrived()).filter((arrival) => arrival.type === 'draft');
		await db
			.update(proposal)
			.set({ outcome: 'rejected' })
			.where(eq(proposal.id, draft!.key.replace('proposal:', '')));
		await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, ids.sennah!));

		expect(await said()).toEqual(['note Aldric Vane']);
	});

	it('lists an entry once however many times it was revealed tonight', async () => {
		await call(end, {});
		await move('rat');
		// Once outside a session and once in one: two rows of the same entry.
		for (const sessionEntityId of [null, ids.session!]) {
			await revealEntityLive(db, {
				universeId,
				entityId: ids.aldric!,
				sessionEntityId,
				confirmedBy: userId
			});
		}

		expect((await arrived()).map((arrival) => arrival.key)).toEqual([`reveal:${ids.aldric}`]);
	});

	it('names a note about an entry only the GM sees as such', async () => {
		await call(note, { targetEntityId: ids.sennah, note: 'She knows.' });

		expect((await arrived())[0]).toMatchObject({
			type: 'note',
			name: 'Mother Sennah',
			onlyYou: true
		});
	});

	it('writes a note so that players never read it (LOR-2272)', async () => {
		const response = await call(note, {
			targetEntityId: ids.corvin,
			note: 'He hesitated.\n:::\nHe knows the captain.'
		});
		const { proposal: filed } = (await response.json()) as {
			proposal: { patch: { after: string } };
		};

		expect(stripSecretsForPlayers(filed.patch.after)).toBe('Text.');
		expect(filed.patch.after).toContain('He knows the captain.');
	});

	it('counts at closing what waits for the places already left too', async () => {
		await call(end, {});
		await move('rat');
		await npc('rat');
		await call(note, { targetEntityId: ids.aldric, note: 'One more.' });
		await move('cairnmouth');

		const response = await call(end, {});

		expect(await response.json()).toMatchObject({ waiting: 2 });
	});
});
