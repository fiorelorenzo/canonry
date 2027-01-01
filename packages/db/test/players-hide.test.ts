/** LOR-2272: nothing reaches players that the GM did not tick, and each thing that did can be
 * taken back. */
import { asSecretBlock, stripSecretsForPlayers } from '@canonry/lang';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	entriesWithOpenNotes,
	hideFromPlayers,
	hideOldTableNotes,
	publicEntityBySlug,
	publicMediaAssetById,
	publicSessionDiary,
	restorePlayers,
	revealChosen,
	revealedDrift,
	revealEntityLive,
	revealOffer,
	revealTapped,
	tapOffer,
	undoable,
	type Db,
	type PublicFullEntity,
	type RevealChosenInput
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { mediaAsset } from '../src/schema/media.js';
import { revealedEntry } from '../src/schema/players.js';
import { proposal, proposalPlan } from '../src/schema/proposal.js';
import { revision } from '../src/schema/revision.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { addressOf } from './player-address.js';

const BODY = 'Sennah keeps the inn. She came from the north.';

describe('what players get and can lose again (LOR-2272)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world(body = BODY) {
		const u = await insertHomebrewUniverse(db);
		const make = async (kind: 'session' | 'character', name: string, text = '') => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique('e'),
					body: text
				})
				.returning();
			return row!;
		};
		const one = await make('session', 'Session 1');
		const three = await make('session', 'Session 3');
		const sennah = await make('character', 'Sennah', body);
		await db
			.update(entity)
			.set({ aliases: [{ text: 'The Winter Surgeon', language: 'en' }] })
			.where(eq(entity.id, sennah.id));
		const [portrait] = await db
			.insert(mediaAsset)
			.values({
				universeId: u.id,
				entityId: sennah.id,
				kind: 'image',
				path: unique('portrait'),
				mimeType: 'image/png'
			})
			.returning();
		const keys = async (...starts: string[]) =>
			(await revealOffer(db, u.id, sennah.id))!.parts.flatMap((part) =>
				part.kind === 'sentence' && starts.some((start) => part.text.startsWith(start))
					? [part.key]
					: []
			);
		const reveal = (choice: Partial<RevealChosenInput>, sessionEntityId = one.id) =>
			revealChosen(db, {
				universeId: u.id,
				entityId: sennah.id,
				sessionEntityId,
				sentences: [],
				headings: [],
				claimIds: [],
				...choice
			});
		const read = async () =>
			(await publicEntityBySlug(db, u.id, addressOf(sennah))) as PublicFullEntity | undefined;
		const hide = (thing: Parameters<typeof hideFromPlayers>[1]['thing']) =>
			hideFromPlayers(db, { universeId: u.id, entityId: sennah.id, thing });
		const picture = () => publicMediaAssetById(db, u.id, portrait!.id);
		return { u, one, three, sennah, portrait: portrait!, keys, reveal, read, hide, picture };
	}

	it('gives a ticked sentence with no picture and no other name', async () => {
		const w = await world();
		await w.reveal({ sentences: await w.keys('Sennah') });

		expect(await w.read()).toMatchObject({
			body: 'Sennah keeps the inn.',
			aliases: [],
			images: []
		});
		expect(await w.picture()).toBeUndefined();
	});

	it('gives no picture on a tap of the whole entry either, unless asked', async () => {
		const w = await world();
		await revealEntityLive(db, { universeId: w.u.id, entityId: w.sennah.id });
		expect(await w.picture()).toBeUndefined();
		// Left out is still to reveal, not an older version.
		expect(await revealedDrift(db, w.u.id)).toEqual([]);
	});

	it('leaves a sentence that may give the plot away out of a tap, unless ticked', async () => {
		const w = await world(`${BODY} She poisoned the duke.`);
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId: w.u.id, trigger: 'import', summary: 'An import' })
			.returning();
		const [applied] = await db
			.insert(revision)
			.values({
				universeId: w.u.id,
				entityId: w.sennah.id,
				authorKind: 'ai_accepted',
				name: 'Sennah',
				body: w.sennah.body
			})
			.returning();
		await db.insert(proposal).values({
			universeId: w.u.id,
			planId: plan!.id,
			trigger: 'import',
			kind: 'update',
			targetEntityId: w.sennah.id,
			appliedRevisionId: applied!.id,
			outcome: 'accepted',
			patch: { plot: ['She poisoned the duke.'] },
			evidence: {}
		});
		const tap = {
			universeId: w.u.id,
			entityId: w.sennah.id,
			sessionEntityId: w.one.id,
			confirmedBy: w.u.ownerUserId!
		};
		// Each press answers the question as it stands then.
		const press = async (pictures: boolean, marked: boolean) =>
			revealTapped(db, {
				...tap,
				pictures,
				marked,
				asked: (await tapOffer(db, w.u.id, w.sennah.id))!.asked
			});
		expect(await tapOffer(db, w.u.id, w.sennah.id)).toMatchObject({ pictures: [w.portrait.id] });

		await press(false, false);
		expect(await w.read()).toMatchObject({ body: BODY, images: [], aliases: [] });

		await press(true, true);
		expect((await w.read())!.body).toContain('poisoned');
		expect(await w.picture()).toBeDefined();
	});

	it('hides a sentence, a picture and a name each on its own', async () => {
		const w = await world();
		await w.reveal({
			sentences: await w.keys('Sennah', 'She came'),
			imageIds: [w.portrait.id],
			names: ['The Winter Surgeon']
		});
		expect(await w.picture()).toBeDefined();

		const [north] = await w.keys('She came');
		expect(await w.hide({ kind: 'sentence', key: north! })).toBe(true);
		expect(await w.read()).toMatchObject({
			body: 'Sennah keeps the inn.',
			aliases: [{ text: 'The Winter Surgeon' }],
			images: [{ id: w.portrait.id }]
		});
		expect(await w.hide({ kind: 'picture', id: w.portrait.id })).toBe(true);
		expect(await w.picture()).toBeUndefined();
		expect(await w.hide({ kind: 'name', text: 'The Winter Surgeon' })).toBe(true);
		expect(await w.read()).toMatchObject({ aliases: [], images: [] });

		expect(await revealedDrift(db, w.u.id)).toEqual([]);
		expect((await revealOffer(db, w.u.id, w.sennah.id))!.revealed).toBe('part');
	});

	it('hides the whole page', async () => {
		const w = await world();
		await w.reveal({ sentences: await w.keys('Sennah') });
		expect(await w.hide({ kind: 'page' })).toBe(true);
		expect(await w.read()).toBeUndefined();
		expect(await publicSessionDiary(db, w.u.id)).toEqual([]);
	});

	it('undoes a reveal to what players had, and refuses once that has changed', async () => {
		const w = await world();
		await w.reveal({ sentences: await w.keys('Sennah') });
		const before = await w.read();
		const more = { sentences: await w.keys('She came'), imageIds: [w.portrait.id] };
		const input = { universeId: w.u.id, entityId: w.sennah.id, sessionEntityId: w.three.id };
		const { snapshot } = await undoable(db, input, (tx) =>
			revealChosen(tx, { ...input, headings: [], claimIds: [], ...more })
		);

		expect(await restorePlayers(db, snapshot)).toBe(true);
		expect(await w.read()).toEqual(before);
		expect(await w.picture()).toBeUndefined();

		const again = await undoable(db, input, (tx) =>
			revealChosen(tx, { ...input, headings: [], claimIds: [], ...more })
		);
		await w.hide({ kind: 'picture', id: w.portrait.id });
		expect(await restorePlayers(db, again.snapshot)).toBe(false);
		expect((await w.read())!.body).toContain('north');
	});

	it('keeps the session they first knew it in, and lists it in the diary once', async () => {
		const w = await world();
		await w.reveal({ sentences: await w.keys('Sennah') });
		await revealEntityLive(db, {
			universeId: w.u.id,
			entityId: w.sennah.id,
			sessionEntityId: w.three.id
		});

		expect((await w.read())!.revealedInSession).toBe('Session 1');
		const listed = (await publicSessionDiary(db, w.u.id)).flatMap((night) =>
			night.revelations.map((found) => [night.name, found.kind])
		);
		expect(listed).toEqual([['Session 1', 'entity']]);
	});

	it('says hidden text is still read only when what they read holds it', async () => {
		const w = await world();
		await w.reveal({ sentences: await w.keys('Sennah', 'She came') });
		const save = async (body: string) => {
			await db.update(entity).set({ body }).where(eq(entity.id, w.sennah.id));
			await db
				.update(revealedEntry)
				.set({ secretsPending: false })
				.where(eq(revealedEntry.entityId, w.sennah.id));
		};
		// A new secret they never read, beside an edit.
		await save(`${BODY} New line.\n\n${asSecretBlock('She hesitated at the name.')}`);
		await revealEntityLive(db, { universeId: w.u.id, entityId: w.sennah.id });
		expect((await revealedDrift(db, w.u.id)).map((d) => d.fencedSince)).not.toContain(true);
		// A sentence they read, reworded past recognising and then hidden.
		await save(`Sennah keeps the inn.\n\n${asSecretBlock('Born over the mountains.')}`);
		expect((await revealedDrift(db, w.u.id))[0]!.fencedSince).toBe(true);
	});

	it('hides the table notes players were not given, and names the ones they were', async () => {
		const note = 'Sennah hesitated.\n\nShe knows the captain.';
		const old = `**Table note, 1 Jan 2027, 19:05:** ${note}`;
		const unseen = await world(`${BODY}\n\n${old}`);
		const seen = await world(`${BODY}\n\n${old}`);
		await revealEntityLive(db, { universeId: seen.u.id, entityId: seen.sennah.id });
		await unseen.reveal({ sentences: await unseen.keys('Sennah keeps') });
		const filed = async (w: typeof unseen) => {
			const [plan] = await db
				.insert(proposalPlan)
				.values({ universeId: w.u.id, trigger: 'table', summary: 'A note' })
				.returning();
			await db.insert(proposal).values({
				universeId: w.u.id,
				planId: plan!.id,
				trigger: 'table',
				kind: 'update',
				targetEntityId: w.sennah.id,
				outcome: 'accepted',
				patch: {},
				evidence: { source: 'table-quick-note', note }
			});
		};
		await filed(unseen);
		await filed(seen);
		const body = async (w: typeof unseen) =>
			(await db.select().from(entity).where(eq(entity.id, w.sennah.id)))[0]!.body;

		await hideOldTableNotes(db);

		expect(stripSecretsForPlayers(await body(unseen))).toBe(BODY);
		expect(await body(seen)).toBe(`${BODY}\n\n${old}`);
		expect((await unseen.read())!.body).toBe('Sennah keeps the inn.');
		expect(await entriesWithOpenNotes(db, seen.u.id)).toHaveLength(1);
		expect(await entriesWithOpenNotes(db, unseen.u.id)).toEqual([]);

		// Taken out of its block by the GM, it stays out.
		await db
			.update(entity)
			.set({ body: `${BODY}\n\n${old}` })
			.where(eq(entity.id, unseen.sennah.id));
		await hideOldTableNotes(db);
		expect(await body(unseen)).toBe(`${BODY}\n\n${old}`);
	});

	it('fences what is surely an edited note of several paragraphs, and lists the entry', async () => {
		const note = 'Sennah hesitated.\n\nShe knows the captain.\n\nShe lied about the north.';
		const label = '**Table note, 1 Jan 2027, 19:05:** ';
		// The middle paragraph was reworded since, and the GM wrote a line after it.
		const w = await world(
			`${BODY}\n\n${label}Sennah hesitated.\n\nShe knew the captain well.\n\nShe lied about the north.\n\nThe inn is warm.`
		);
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId: w.u.id, trigger: 'table', summary: 'A note' })
			.returning();
		await db.insert(proposal).values({
			universeId: w.u.id,
			planId: plan!.id,
			trigger: 'table',
			kind: 'update',
			targetEntityId: w.sennah.id,
			outcome: 'accepted',
			patch: {},
			evidence: { source: 'table-quick-note', note }
		});

		await hideOldTableNotes(db);

		const [entry] = await db.select().from(entity).where(eq(entity.id, w.sennah.id));
		expect(stripSecretsForPlayers(entry!.body).split(/\n+/).filter(Boolean)).toEqual([
			BODY,
			'She knew the captain well.',
			'The inn is warm.'
		]);
		expect(await entriesWithOpenNotes(db, w.u.id)).toMatchObject([{ edited: true, read: false }]);

		// Saved by the GM since, it has been looked at.
		await db
			.update(entity)
			.set({ updatedAt: new Date(Date.now() + 1000) })
			.where(eq(entity.id, w.sennah.id));
		expect(await entriesWithOpenNotes(db, w.u.id)).toEqual([]);
	});
});
