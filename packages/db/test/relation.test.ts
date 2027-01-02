import { and, eq, inArray, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, relationsFor, type Db } from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { claim } from '../src/schema/claim.js';
import { relationType, relationTypeLabel } from '../src/schema/relation.js';
import { expectConstraintViolation, insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';

/** What every relation row carries about time when its claim has no interval (LOR-1234): the
 * claim behind it, open on both ends, with no in-world date. */
const OPEN_ENDED = {
	claimIds: [expect.any(String)],
	validFrom: null,
	validTo: null,
	validLabel: null,
	derived: false,
	chain: null
};

describe('relation', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function commandsPair() {
		const u = await insertHomebrewUniverse(db);
		const [rt] = await db
			.insert(relationType)
			.values({
				universeId: u.id,
				label: 'commands',
				inverseLabel: 'commanded by',
				cardinality: 'one_to_many',
				allowedFrom: ['character'],
				allowedTo: ['character']
			})
			.returning();
		const [general] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'General',
				slug: unique('general')
			})
			.returning();
		const [soldier] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Soldier',
				slug: unique('soldier')
			})
			.returning();
		if (!rt || !general || !soldier) throw new Error('fixture setup failed');
		return { u, rt, general, soldier };
	}

	it('rejects inserting the same relationship twice from the same source', async () => {
		const { u, rt, general, soldier } = await commandsPair();
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: rt.id,
			subjectEntityId: general.id,
			objectEntityId: soldier.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		await expectConstraintViolation(
			db.insert(claim).values({
				universeId: u.id,
				predicateId: rt.id,
				subjectEntityId: general.id,
				objectEntityId: soldier.id,
				sourceKind: 'gm',
				authorKind: 'human'
			}),
			'claim_entity_active_key'
		);
	});

	it('rejects a relation from an entity to itself', async () => {
		const { u, rt, general } = await commandsPair();
		await expectConstraintViolation(
			db.insert(claim).values({
				universeId: u.id,
				predicateId: rt.id,
				subjectEntityId: general.id,
				objectEntityId: general.id,
				sourceKind: 'gm',
				authorKind: 'human'
			}),
			'claim_subject_ne_object'
		);
	});

	it('renders "commands" from one end and "commanded by" from the other, from one stored row', async () => {
		const { u, rt, general, soldier } = await commandsPair();
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: rt.id,
			subjectEntityId: general.id,
			objectEntityId: soldier.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});

		const fromGeneral = await relationsFor(db, general.id);
		expect(fromGeneral).toContainEqual({
			key: rt.key,
			label: 'commands',
			other: { id: soldier.id, name: soldier.name, type: 'character', slug: soldier.slug },
			direction: 'from',
			...OPEN_ENDED,
			read: null,
			kept: true
		});

		const fromSoldier = await relationsFor(db, soldier.id);
		expect(fromSoldier).toContainEqual({
			key: rt.key,
			label: 'commanded by',
			other: { id: general.id, name: general.name, type: 'character', slug: general.slug },
			direction: 'to',
			...OPEN_ENDED,
			read: null,
			kept: true
		});
	});

	it('orders results by label, then the other entity name, so the panel never reshuffles', async () => {
		const { u, rt, general } = await commandsPair();
		const [zed] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Zed',
				slug: unique('zed')
			})
			.returning();
		const [amy] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Amy',
				slug: unique('amy')
			})
			.returning();
		if (!zed || !amy) throw new Error('fixture setup failed');

		// Inserted out of name order, on purpose.
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: rt.id,
			subjectEntityId: general.id,
			objectEntityId: zed.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: rt.id,
			subjectEntityId: general.id,
			objectEntityId: amy.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});

		const result = await relationsFor(db, general.id);
		expect(result).toEqual([
			{
				key: rt.key,
				label: 'commands',
				other: { id: amy.id, name: amy.name, type: 'character', slug: amy.slug },
				direction: 'from',
				...OPEN_ENDED,
				read: null,
				kept: true
			},
			{
				key: rt.key,
				label: 'commands',
				other: { id: zed.id, name: zed.name, type: 'character', slug: zed.slug },
				direction: 'from',
				...OPEN_ENDED,
				read: null,
				kept: true
			}
		]);
	});

	it('rejects a second global relation type with a label already in the shipped catalogue', async () => {
		// "commands" is seeded by migrations/0000_baseline.sql with universe_id null. A nulls-not-distinct
		// constraint is what makes this a real conflict instead of two silently coexisting
		// global types with the same label.
		await expectConstraintViolation(
			db.insert(relationType).values({
				universeId: null,
				label: 'commands',
				inverseLabel: 'led by',
				cardinality: 'one_to_many',
				allowedFrom: ['character'],
				allowedTo: ['character']
			}),
			'relation_type_universe_label_key'
		);
	});

	it('allows a universe-scoped relation type to reuse a label from the shipped catalogue', async () => {
		const u = await insertHomebrewUniverse(db);
		await expect(
			db.insert(relationType).values({
				universeId: u.id,
				label: 'commands',
				inverseLabel: 'led by',
				cardinality: 'one_to_many',
				allowedFrom: ['character'],
				allowedTo: ['character']
			})
		).resolves.not.toThrow();
	});

	// #198: `relationsFor`'s `locale` parameter, the entry panel's own read (a universe's
	// own type has no i18n catalogue entry, so this is the only translation source it
	// has - see RelationView's own doc comment).
	it('without a locale, ignores translations entirely and returns the authored label', async () => {
		const { u, rt, general, soldier } = await commandsPair();
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: rt.id,
			subjectEntityId: general.id,
			objectEntityId: soldier.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		await db.insert(relationTypeLabel).values({
			relationTypeId: rt.id,
			locale: 'it',
			label: 'comanda',
			inverseLabel: 'comandato da',
			authorKind: 'human'
		});

		const result = await relationsFor(db, general.id);
		expect(result[0]?.label).toBe('commands');
	});

	it('with a locale but no saved translation, falls back to the authored label', async () => {
		const { u, rt, general, soldier } = await commandsPair();
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: rt.id,
			subjectEntityId: general.id,
			objectEntityId: soldier.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});

		const result = await relationsFor(db, general.id, 'it');
		expect(result[0]?.label).toBe('commands');
	});

	it('with a locale and a saved translation, resolves it per direction', async () => {
		const { u, rt, general, soldier } = await commandsPair();
		await db.insert(claim).values({
			universeId: u.id,
			predicateId: rt.id,
			subjectEntityId: general.id,
			objectEntityId: soldier.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		await db.insert(relationTypeLabel).values({
			relationTypeId: rt.id,
			locale: 'it',
			label: 'comanda',
			inverseLabel: 'comandato da',
			authorKind: 'human'
		});

		const fromGeneral = await relationsFor(db, general.id, 'it');
		expect(fromGeneral[0]?.label).toBe('comanda');
		const fromSoldier = await relationsFor(db, soldier.id, 'it');
		expect(fromSoldier[0]?.label).toBe('comandato da');
	});
});

describe('shipped relation_type catalogue (issue #165)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('ships `part of` and `protects` alongside the original eight labels', async () => {
		const rows = await db
			.select({
				label: relationType.label,
				inverseLabel: relationType.inverseLabel,
				cardinality: relationType.cardinality,
				allowedFrom: relationType.allowedFrom,
				allowedTo: relationType.allowedTo
			})
			.from(relationType)
			.where(
				and(isNull(relationType.universeId), inArray(relationType.label, ['part of', 'protects']))
			);
		const byLabel = new Map(rows.map((r) => [r.label, r]));

		expect(byLabel.get('part of')).toEqual({
			label: 'part of',
			inverseLabel: 'contains',
			cardinality: 'many_to_one',
			allowedFrom: ['place', 'faction'],
			allowedTo: ['place', 'faction']
		});
		expect(byLabel.get('protects')).toEqual({
			label: 'protects',
			inverseLabel: 'protected by',
			cardinality: 'many_to_many',
			allowedFrom: ['character', 'faction'],
			allowedTo: ['character', 'faction']
		});
	});

	it('lets a place be part of a place, which `located in` cannot express', async () => {
		const u = await insertHomebrewUniverse(db);
		const [partOf] = await db
			.select()
			.from(relationType)
			.where(and(isNull(relationType.universeId), eq(relationType.label, 'part of')));
		if (!partOf) throw new Error('migration 0029 did not seed the "part of" relation type');

		const [quarter] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'Quarter',
				slug: unique('quarter')
			})
			.returning();
		const [city] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'City',
				slug: unique('city')
			})
			.returning();
		if (!quarter || !city) throw new Error('fixture setup failed');

		await expect(
			db.insert(claim).values({
				universeId: u.id,
				predicateId: partOf.id,
				subjectEntityId: quarter.id,
				objectEntityId: city.id,
				sourceKind: 'gm',
				authorKind: 'human'
			})
		).resolves.not.toThrow();

		const views = await relationsFor(db, quarter.id);
		expect(views).toContainEqual(
			expect.objectContaining({ label: 'part of', other: expect.objectContaining({ id: city.id }) })
		);
	});
});
