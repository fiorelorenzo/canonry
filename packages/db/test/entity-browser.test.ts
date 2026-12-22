// O1 = C (#283): the entry browser's own query. What is worth proving here is the part the
// old page got wrong rather than the part it got right: a page is a real window over a
// counted total (`+page.server.ts` used to take 500 rows and draw no pages at all), the two
// counts each read their own table, and the order is whatever the header says and nothing
// else.
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	declareSessionContext,
	entityBrowserCounts,
	entityBrowserPage,
	entityByNameOrAlias,
	entityNeighbours,
	nextSessionAfterPlayed,
	pendingReadingDraftNamed,
	relationsFor,
	revealEntityLive,
	type Db
} from '../src/index.js';
import { proposal } from '../src/schema/proposal.js';
import { entity } from '../src/schema/entity.js';
import { claim } from '../src/schema/claim.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { insertFact, insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';

describe('entityBrowserPage', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function insertEntity(
		universeId: string,
		name: string,
		overrides: Partial<typeof entity.$inferInsert> = {}
	) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name,
				slug: unique(name.toLowerCase().replace(/[^a-z0-9]+/g, '-')),
				...overrides
			})
			.returning();
		if (!row) throw new Error('entity insert returned no row');
		return row;
	}

	it('pages a world larger than one page, with the total behind it', async () => {
		const u = await insertHomebrewUniverse(db);
		// Distinct `updatedAt` per row so the default recency order is total, not a tie the
		// secondary name key has to break - this test is about the window, not about ties.
		for (let i = 0; i < 7; i += 1) {
			await insertEntity(u.id, `Entry ${String(i).padStart(2, '0')}`, {
				updatedAt: new Date(Date.UTC(2026, 0, 1 + i))
			});
		}

		const first = await entityBrowserPage(db, u.id, { limit: 3, offset: 0 });
		expect(first.total).toBe(7);
		expect(first.rows.map((r) => r.name)).toEqual(['Entry 06', 'Entry 05', 'Entry 04']);

		const second = await entityBrowserPage(db, u.id, { limit: 3, offset: 3 });
		expect(second.total).toBe(7);
		expect(second.rows.map((r) => r.name)).toEqual(['Entry 03', 'Entry 02', 'Entry 01']);

		const last = await entityBrowserPage(db, u.id, { limit: 3, offset: 6 });
		expect(last.rows.map((r) => r.name)).toEqual(['Entry 00']);
	});

	it('reports the true total for an offset past the end, rather than zero', async () => {
		const u = await insertHomebrewUniverse(db);
		await insertEntity(u.id, 'Only One');

		const beyond = await entityBrowserPage(db, u.id, { limit: 25, offset: 25 });
		expect(beyond.rows).toEqual([]);
		// The footer divides this into pages, so a wrong answer here is what makes a page
		// count a lie: "page 2 of 0" instead of a page the caller can clamp back to 1.
		expect(beyond.total).toBe(1);
	});

	it('counts the same way the relations panel lists: a mutual edge is two relationships, two sources of one edge are one', async () => {
		const u = await insertHomebrewUniverse(db);
		const [allyOf] = await db
			.select()
			.from(relationType)
			.where(and(isNull(relationType.universeId), eq(relationType.key, 'ally_of')));
		const a = await insertEntity(u.id, 'Aldric');
		const b = await insertEntity(u.id, 'Sennah');
		const edge = (from: string, to: string, sourceKind: 'gm' | 'proposal') => ({
			universeId: u.id,
			predicateId: allyOf!.id,
			subjectEntityId: from,
			objectEntityId: to,
			sourceKind,
			authorKind: sourceKind === 'gm' ? ('human' as const) : ('ai_accepted' as const)
		});
		await db
			.insert(claim)
			.values([edge(a.id, b.id, 'gm'), edge(a.id, b.id, 'proposal'), edge(b.id, a.id, 'gm')]);

		const page = await entityBrowserPage(db, u.id, { sort: 'name', direction: 'asc' });
		const count = (name: string) => page.rows.find((row) => row.name === name)?.relationCount;
		expect(count('Aldric')).toBe((await relationsFor(db, a.id)).length);
		expect(count('Sennah')).toBe((await relationsFor(db, b.id)).length);
		expect(count('Aldric')).toBe(2);
	});

	it('counts a relationship that held twice as two, the way the relations panel lists it', async () => {
		const u = await insertHomebrewUniverse(db);
		const [allyOf] = await db
			.select()
			.from(relationType)
			.where(and(isNull(relationType.universeId), eq(relationType.key, 'ally_of')));
		const a = await insertEntity(u.id, 'Aldric');
		const b = await insertEntity(u.id, 'Sennah');
		const edge = (
			sourceKind: 'gm' | 'proposal',
			validFrom: number | null,
			validTo: number | null
		) => ({
			universeId: u.id,
			predicateId: allyOf!.id,
			subjectEntityId: a.id,
			objectEntityId: b.id,
			sourceKind,
			authorKind: sourceKind === 'gm' ? ('human' as const) : ('ai_accepted' as const),
			validFrom,
			validTo
		});
		// Allies until session 5 and again from session 8, said by the GM; the same first stretch
		// said again by an import (one relationship); and an open-ended one from another source.
		await db
			.insert(claim)
			.values([
				edge('gm', null, 5),
				edge('gm', 8, null),
				edge('proposal', null, 5),
				edge('proposal', null, null)
			]);

		const page = await entityBrowserPage(db, u.id, { sort: 'name', direction: 'asc' });
		const listed = await relationsFor(db, a.id);
		expect(listed).toHaveLength(3);
		expect(page.rows.find((row) => row.name === 'Aldric')?.relationCount).toBe(listed.length);
		expect(page.rows.find((row) => row.name === 'Sennah')?.relationCount).toBe(
			(await relationsFor(db, b.id)).length
		);
	});

	it('counts relations from both ends and facts on their own entity', async () => {
		const u = await insertHomebrewUniverse(db);
		const [rt] = await db
			.insert(relationType)
			.values({
				universeId: u.id,
				label: 'employs',
				inverseLabel: 'employed by',
				cardinality: 'one_to_many',
				allowedFrom: ['character'],
				allowedTo: ['character']
			})
			.returning();
		if (!rt) throw new Error('relation type insert returned no row');

		const aldric = await insertEntity(u.id, 'Aldric Vane');
		const iselde = await insertEntity(u.id, 'Iselde Wrenn');
		const corvin = await insertEntity(u.id, 'Corvin Ashe');

		// Aldric is the `from` end of one and the `to` end of another: two relationships,
		// read from either side, which is what the relations panel itself shows.
		await db.insert(claim).values([
			{
				universeId: u.id,
				predicateId: rt.id,
				subjectEntityId: aldric.id,
				objectEntityId: iselde.id,
				sourceKind: 'gm',
				authorKind: 'human'
			},
			{
				universeId: u.id,
				predicateId: rt.id,
				subjectEntityId: corvin.id,
				objectEntityId: aldric.id,
				sourceKind: 'gm',
				authorKind: 'human'
			}
		]);

		const body = 'He drinks at the Gilded Rat. Nobody asks him to leave.';
		const [rev] = await db
			.insert(revision)
			.values({
				universeId: u.id,
				entityId: aldric.id,
				authorKind: 'human',
				name: aldric.name,
				aliases: [],
				body
			})
			.returning();
		if (!rev) throw new Error('revision insert returned no row');
		await insertFact(db, {
			universeId: u.id,
			entityId: aldric.id,
			statement: 'Aldric drinks at the Gilded Rat.',
			sourceRevisionId: rev.id,
			spanStart: 0,
			spanEnd: 28,
			authorKind: 'human'
		});
		await insertFact(db, {
			universeId: u.id,
			entityId: aldric.id,
			statement: 'Nobody asks Aldric to leave.',
			sourceRevisionId: rev.id,
			spanStart: 29,
			spanEnd: body.length,
			authorKind: 'ai_accepted'
		});

		const page = await entityBrowserPage(db, u.id, { sort: 'name', direction: 'asc' });
		const byName = new Map(page.rows.map((row) => [row.name, row]));
		expect(byName.get('Aldric Vane')).toMatchObject({ relationCount: 2, factCount: 2 });
		expect(byName.get('Iselde Wrenn')).toMatchObject({ relationCount: 1, factCount: 0 });
		expect(byName.get('Corvin Ashe')).toMatchObject({ relationCount: 1, factCount: 0 });
	});

	it('sorts by any column the table draws, in both directions', async () => {
		const u = await insertHomebrewUniverse(db);
		await insertEntity(u.id, 'Beta', {
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			updatedAt: new Date(Date.UTC(2026, 0, 3))
		});
		await insertEntity(u.id, 'alpha', {
			kindId: SHIPPED_ENTITY_KIND_ID.faction,
			updatedAt: new Date(Date.UTC(2026, 0, 1))
		});
		await insertEntity(u.id, 'Gamma', {
			kindId: SHIPPED_ENTITY_KIND_ID.character,
			updatedAt: new Date(Date.UTC(2026, 0, 2))
		});

		const byName = await entityBrowserPage(db, u.id, { sort: 'name', direction: 'asc' });
		// Case-insensitive, or a lowercase name sorts after every capitalised one.
		expect(byName.rows.map((r) => r.name)).toEqual(['alpha', 'Beta', 'Gamma']);

		const byNameDesc = await entityBrowserPage(db, u.id, { sort: 'name', direction: 'desc' });
		expect(byNameDesc.rows.map((r) => r.name)).toEqual(['Gamma', 'Beta', 'alpha']);

		const byType = await entityBrowserPage(db, u.id, { sort: 'type', direction: 'asc' });
		expect(byType.rows.map((r) => r.type)).toEqual(['character', 'place', 'faction']);

		const byChanged = await entityBrowserPage(db, u.id, { sort: 'changed', direction: 'asc' });
		expect(byChanged.rows.map((r) => r.name)).toEqual(['alpha', 'Gamma', 'Beta']);
	});

	it('narrows by type and by a name or alias substring, and the total narrows with it', async () => {
		const u = await insertHomebrewUniverse(db);
		await insertEntity(u.id, 'Aldric Vane');
		await insertEntity(u.id, 'The Gilded Rat', {
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			aliases: [{ text: 'The Gilded Rat Tavern', language: 'en' }]
		});
		await insertEntity(u.id, 'Cairnmouth', { kindId: SHIPPED_ENTITY_KIND_ID.place });

		const places = await entityBrowserPage(db, u.id, { type: 'place' });
		expect(places.total).toBe(2);

		const byName = await entityBrowserPage(db, u.id, { query: 'aldric' });
		expect(byName.total).toBe(1);
		expect(byName.rows[0]?.name).toBe('Aldric Vane');

		const byAlias = await entityBrowserPage(db, u.id, { query: 'tavern' });
		expect(byAlias.total).toBe(1);
		expect(byAlias.rows[0]?.name).toBe('The Gilded Rat');

		// Filters compose: a query plus a type that excludes its only hit is honestly empty.
		const composed = await entityBrowserPage(db, u.id, { query: 'aldric', type: 'place' });
		expect(composed.total).toBe(0);
		expect(composed.rows).toEqual([]);
	});

	it('finds an entity by a word that only appears in its body (R12, round thirteen)', async () => {
		const u = await insertHomebrewUniverse(db);
		await insertEntity(u.id, 'Aldric Vane', {
			body: 'Aldric argued with the guild over the payroll for three weeks.'
		});
		await insertEntity(u.id, 'Cairnmouth', {
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			body: 'A quiet fishing town.'
		});

		const byBody = await entityBrowserPage(db, u.id, { query: 'payroll' });
		expect(byBody.total).toBe(1);
		expect(byBody.rows[0]?.name).toBe('Aldric Vane');
	});

	it('counts a body match with the same predicate the page reads, not with rows.length', async () => {
		const u = await insertHomebrewUniverse(db);
		await insertEntity(u.id, 'Aldric Vane', { body: 'The payroll dispute started here.' });
		await insertEntity(u.id, 'Cairnmouth', {
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			body: 'The payroll office moved to Cairnmouth after the freeze.'
		});
		await insertEntity(u.id, 'The Gilded Rat', {
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			body: 'No mention of that word.'
		});

		// A page narrower than the total is exactly the case that breaks a footer built off
		// `rows.length`: the count subquery has to read the same predicate as the row query
		// for "2 entries match" to stay true under a `limit` of 1.
		const byBody = await entityBrowserPage(db, u.id, { query: 'payroll', limit: 1 });
		expect(byBody.total).toBe(2);
		expect(byBody.rows).toHaveLength(1);
	});

	it('never reads another world’s entries', async () => {
		const mine = await insertHomebrewUniverse(db);
		const theirs = await insertHomebrewUniverse(db);
		await insertEntity(mine.id, 'Mine');
		await insertEntity(theirs.id, 'Theirs');

		const page = await entityBrowserPage(db, mine.id, {});
		expect(page.total).toBe(1);
		expect(page.rows.map((r) => r.name)).toEqual(['Mine']);
	});

	/** A world with one entry of each sort the filters tell apart. */
	async function filteredWorld() {
		const u = await insertHomebrewUniverse(db);
		const session = await insertEntity(u.id, 'Session one', {
			kindId: SHIPPED_ENTITY_KIND_ID.session
		});
		const known = await insertEntity(u.id, 'Known');
		const secret = await insertEntity(u.id, 'Secret');
		const asked = await insertEntity(u.id, 'Asked');
		const flagged = await insertEntity(u.id, 'Flagged by a rule');
		for (const row of [known, secret]) {
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: row.id,
				sessionEntityId: session.id
			});
		}
		// Revealed while it was open to players, and kept since.
		await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, secret.id));
		const [allyOf] = await db
			.select()
			.from(relationType)
			.where(and(isNull(relationType.universeId), eq(relationType.key, 'ally_of')));
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: allyOf!.id,
			subjectEntityId: known.id,
			objectEntityId: asked.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		const pending = {
			universeId: u.id,
			outcome: 'pending' as const,
			patch: {},
			trigger: 'save' as const
		};
		await db.insert(proposal).values([
			{ ...pending, kind: 'update', targetEntityId: asked.id },
			{ ...pending, kind: 'update', targetEntityId: asked.id, outcome: 'rejected' },
			{ ...pending, kind: 'flag', trigger: 'rules', targetEntityId: flagged.id, flagKey: 'k' }
		]);
		return { u, session, known, secret, asked, flagged };
	}

	const names = async (universeId: string, filters: Parameters<typeof entityBrowserPage>[2]) =>
		(
			await entityBrowserPage(db, universeId, { ...filters, sort: 'name', direction: 'asc' })
		).rows.map((row) => row.name);

	it('filters by what the players know, what waits and what is linked to nothing', async () => {
		const { u } = await filteredWorld();
		// A GM-only entry with a revelation is still not known to the players.
		expect(await names(u.id, { revealed: true })).toEqual(['Known']);
		expect(await names(u.id, { revealed: false })).toEqual([
			'Asked',
			'Flagged by a rule',
			'Secret',
			'Session one'
		]);
		// A rule's flag waits in the queue like any other (RD8); a rejected proposal waits no longer.
		expect(await names(u.id, { waiting: true })).toEqual(['Asked', 'Flagged by a rule']);
		expect(await names(u.id, { unlinked: true })).toEqual([
			'Flagged by a rule',
			'Secret',
			'Session one'
		]);
		expect(await names(u.id, { unlinked: true, revealed: false, query: 'secret' })).toEqual([
			'Secret'
		]);
	});

	it('counts each filter over the whole world, as many as the filter lists', async () => {
		const { u } = await filteredWorld();
		expect(await entityBrowserCounts(db, u.id)).toEqual({
			total: 5,
			revealed: 1,
			waiting: 2,
			unlinked: 3
		});
		const page = await entityBrowserPage(db, u.id, {
			waiting: true,
			sort: 'name',
			direction: 'asc'
		});
		expect(page.total).toBe(2);
		expect(page.rows[0]).toMatchObject({ waitingCount: 1, revealed: false, relationCount: 1 });
	});

	it('names the linked entries of many rows at once, capped, with the true total', async () => {
		const { u, known, asked, secret } = await filteredWorld();
		const [allyOf] = await db
			.select()
			.from(relationType)
			.where(and(isNull(relationType.universeId), eq(relationType.key, 'ally_of')));
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: allyOf!.id,
			subjectEntityId: secret.id,
			objectEntityId: asked.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		const found = await entityNeighbours(db, [known.id, asked.id], 1);
		expect(found.get(known.id)).toMatchObject({ total: 1, entries: [{ name: 'Asked' }] });
		expect(found.get(asked.id)?.total).toBe(2);
		expect(found.get(asked.id)?.entries.map((entry) => entry.name)).toEqual(['Known']);
	});

	it('finds the entry that already goes by a name, by alias too and whatever the case', async () => {
		const u = await insertHomebrewUniverse(db);
		await insertEntity(u.id, 'The Gilded Rat', {
			aliases: [{ text: 'Il Ratto Dorato', language: 'it' }]
		});
		expect((await entityByNameOrAlias(db, u.id, 'the gilded rat'))?.name).toBe('The Gilded Rat');
		expect((await entityByNameOrAlias(db, u.id, 'IL RATTO DORATO'))?.name).toBe('The Gilded Rat');
		expect(await entityByNameOrAlias(db, u.id, 'The Gilded')).toBeNull();
		const other = await insertHomebrewUniverse(db);
		expect(await entityByNameOrAlias(db, other.id, 'The Gilded Rat')).toBeNull();
	});

	it('gives the kind a reading asked about, and nothing a model drafted any other way', async () => {
		const u = await insertHomebrewUniverse(db);
		const draft = (name: string, trigger: 'save' | 'audit') => ({
			universeId: u.id,
			trigger,
			kind: 'draft_entity' as const,
			patch: { name, type: 'place' },
			evidence: [{ kind: 'entry_quote', entityName: 'Valdoria', quote: `${name} is on the pier.` }]
		});
		await db.insert(proposal).values([draft('Tide Market', 'save'), draft('Old Pier', 'audit')]);
		expect(await pendingReadingDraftNamed(db, u.id, 'tide market')).toEqual({
			kind: 'place',
			entryName: 'Valdoria',
			quote: 'Tide Market is on the pier.'
		});
		expect(await pendingReadingDraftNamed(db, u.id, 'Old Pier')).toBeNull();
	});

	it('names a next session only after one the table has used', async () => {
		const u = await insertHomebrewUniverse(db);
		const session = (name: string) =>
			insertEntity(u.id, name, { kindId: SHIPPED_ENTITY_KIND_ID.session });
		const [one, two] = [await session('One'), await session('Two'), await session('Three')];
		// Three sessions written down and none played: the list does not say which is next.
		expect(await nextSessionAfterPlayed(db, u.id)).toBeNull();
		// Opening the table plays nothing: something has to happen (B228).
		await declareSessionContext(db, { universeId: u.id, sessionEntityId: one!.id });
		expect(await nextSessionAfterPlayed(db, u.id)).toBeNull();
		const met = await insertEntity(u.id, 'Met');
		await revealEntityLive(db, { universeId: u.id, entityId: met.id, sessionEntityId: one!.id });
		expect((await nextSessionAfterPlayed(db, u.id))?.name).toBe('Two');
		await revealEntityLive(db, {
			universeId: u.id,
			entityId: two!.id,
			sessionEntityId: two!.id
		});
		expect((await nextSessionAfterPlayed(db, u.id))?.name).toBe('Three');
	});
});
