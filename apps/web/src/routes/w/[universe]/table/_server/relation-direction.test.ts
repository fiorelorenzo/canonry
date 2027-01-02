/**
 * LOR-1582: a relation is worded from the side of the row it sits on. Table mode printed it from
 * the other end ("Mother Sennah owned by The Gilded Rat"), so every case is read from both ends,
 * in both languages, through the ties the desk reads and the rows the entry panel reads.
 */
import { closeDb, createDb, eq, refreshDerivedClaims, relationsFor, type Db } from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	relationTypeLabel,
	revision,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { relationWord } from '#lib/components/relations/types.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { deskWorld } from './world.js';

describe('the word a relation takes from each end (LOR-1582)', () => {
	let db: Db;
	let universeId: string;
	const ids: Record<string, string> = {};

	async function newEntity(name: string, kindId: string) {
		const [row] = await db
			.insert(entity)
			.values({ universeId, kindId, name, slug: `${randomUUID()}` })
			.returning();
		ids[name] = row!.id;
	}

	async function state(subject: string, key: string, object: string) {
		const [type] = await db.select().from(relationType).where(eq(relationType.key, key));
		await db.insert(claim).values({
			universeId,
			subjectEntityId: ids[subject]!,
			predicateId: type!.id,
			objectEntityId: ids[object]!,
			sourceKind: 'gm',
			authorKind: 'human'
		});
	}

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 2 });
		const userId = `lor-1582-${randomUUID()}`;
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Direction', slug: userId, kind: 'homebrew' })
			.returning();
		universeId = row!.id;

		for (const name of ['Rat', 'Valdoria', 'Casa']) {
			await newEntity(name, SHIPPED_ENTITY_KIND_ID.place);
		}
		for (const name of ['Sennah', 'Pell']) await newEntity(name, SHIPPED_ENTITY_KIND_ID.character);
		await newEntity('Guild', SHIPPED_ENTITY_KIND_ID.faction);

		await state('Sennah', 'owns', 'Rat');
		// The same hold said again by a reading: one link on the desk, the written one.
		const [keeps] = await db.select().from(relationType).where(eq(relationType.key, 'keeps'));
		const [said] = await db
			.insert(revision)
			.values({
				universeId,
				entityId: ids['Sennah']!,
				authorKind: 'human',
				name: 'Sennah',
				aliases: [],
				body: 'Keeps the Rat.'
			})
			.returning();
		await db.insert(claim).values({
			universeId,
			subjectEntityId: ids['Sennah']!,
			sourceRevisionId: said!.id,
			spanStart: 0,
			spanEnd: 14,
			predicateId: keeps!.id,
			objectEntityId: ids['Rat']!,
			sourceKind: 'reading',
			authorKind: 'ai_accepted'
		});
		await state('Pell', 'member_of', 'Guild');
		await state('Sennah', 'ally_of', 'Pell');
		await state('Rat', 'part_of', 'Valdoria');
		await state('Valdoria', 'part_of', 'Casa');

		const [own] = await db
			.insert(relationType)
			.values({
				universeId,
				key: `waters-${randomUUID()}`,
				label: 'waters',
				inverseLabel: 'watered by',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['place']
			})
			.returning();
		await db.insert(relationTypeLabel).values({
			relationTypeId: own!.id,
			locale: 'it',
			label: 'annaffia',
			inverseLabel: 'annaffiato da',
			authorKind: 'human'
		});
		await db.insert(claim).values({
			universeId,
			subjectEntityId: ids.Pell!,
			predicateId: own!.id,
			objectEntityId: ids.Casa!,
			sourceKind: 'gm',
			authorKind: 'human'
		});

		await refreshDerivedClaims(db, universeId, { entityIds: Object.values(ids) });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await closeDb(db);
	});

	/** "<row> <word> <place>" for what the desk says of `row` beside the place `place`. */
	async function deskLine(place: string, row: string, locale: Locale) {
		const { ties } = await deskWorld(db, universeId, { atSession: null, locale });
		const out = ties.find((tie) => tie.from === ids[row] && tie.to === ids[place]);
		const back = ties.find((tie) => tie.to === ids[row] && tie.from === ids[place]);
		return `${row} ${out ? out.label : back!.inverse} ${place}`;
	}

	/** Every line the entry panel of `from` reads about `to`. */
	async function panelLines(from: string, to: string, locale: Locale) {
		const rows = await relationsFor(db, ids[from]!, locale);
		return rows
			.filter((row) => row.other.id === ids[to])
			.map((row) => ({
				line: `${from} ${relationWord(messages(locale).relationTypeLabel, row)} ${to}`,
				derived: row.derived
			}));
	}

	it.each([
		// [table declared at, entry beside it, English, Italian]
		['Rat', 'Sennah', 'Sennah owns Rat', 'Sennah possiede Rat'],
		['Sennah', 'Rat', 'Rat owned by Sennah', 'Rat posseduto da Sennah'],
		['Guild', 'Pell', 'Pell member of Guild', 'Pell membro di Guild'],
		['Pell', 'Guild', 'Guild has member Pell', 'Guild ha come membro Pell'],
		['Pell', 'Sennah', 'Sennah ally of Pell', 'Sennah alleato di Pell'],
		['Sennah', 'Pell', 'Pell ally of Sennah', 'Pell alleato di Sennah'],
		['Casa', 'Pell', 'Pell waters Casa', 'Pell annaffia Casa'],
		['Pell', 'Casa', 'Casa watered by Pell', 'Casa annaffiato da Pell']
	])('pins at %s word the %s row from its own side', async (place, row, en, it_) => {
		expect(await deskLine(place, row, 'en')).toBe(en);
		expect(await deskLine(place, row, 'it')).toBe(it_);
	});

	it('words a derived claim from each end', async () => {
		expect(await panelLines('Rat', 'Casa', 'en')).toEqual([
			{ line: 'Rat part of Casa', derived: true }
		]);
		expect(await panelLines('Casa', 'Rat', 'en')).toEqual([
			{ line: 'Casa contains Rat', derived: true }
		]);
		expect(await panelLines('Rat', 'Casa', 'it')).toEqual([
			{ line: 'Rat parte di Casa', derived: true }
		]);
		expect(await panelLines('Casa', 'Rat', 'it')).toEqual([
			{ line: 'Casa contiene Rat', derived: true }
		]);
	});

	it('says a hold read again only once, as it was written', async () => {
		const world = await deskWorld(db, universeId, { atSession: null, locale: 'it' });
		const held = world.ties.filter((tie) => tie.from === ids['Sennah'] && tie.to === ids['Rat']);
		expect(held.map((tie) => [tie.label, tie.mark])).toEqual([['possiede', null]]);
	});
});
