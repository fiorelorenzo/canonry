import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, type Db } from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { expectConstraintViolation, insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';

describe('entity', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('round-trips aliases with their language and finds an entity by alias containment', async () => {
		const u = await insertHomebrewUniverse(db);
		const aliases = [
			{ text: 'Il Ratto Dorato', language: 'it' },
			{ text: 'Gilded Rat Tavern', language: 'en' },
			{ text: 'the Rat', language: null }
		];
		const [inn] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'the Gilded Rat',
				slug: unique('gilded-rat'),
				aliases
			})
			.returning();
		if (!inn) throw new Error('no entity');
		expect(inn.aliases).toEqual(aliases);

		const found = await db
			.select()
			.from(entity)
			.where(
				and(
					eq(entity.universeId, u.id),
					sql`${entity.aliases} @> '[{"text": "Il Ratto Dorato", "language": "it"}]'::jsonb`
				)
			);
		expect(found).toHaveLength(1);
		expect(found[0]?.id).toBe(inn.id);
	});

	it('refuses an alias list that is not tagged aliases', async () => {
		const u = await insertHomebrewUniverse(db);
		await expectConstraintViolation(
			db.insert(entity).values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'Plain',
				slug: unique('plain'),
				aliases: ['a plain name'] as never
			}),
			'entity_aliases_valid'
		);
	});

	it('defaults aliases to an empty array', async () => {
		const u = await insertHomebrewUniverse(db);
		const [row] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Nobody',
				slug: unique('nobody')
			})
			.returning();
		expect(row?.aliases).toEqual([]);
	});

	it('scopes slug uniqueness to the universe, not globally', async () => {
		const u1 = await insertHomebrewUniverse(db);
		const u2 = await insertHomebrewUniverse(db);
		const slug = unique('shared-entity-slug');

		await db
			.insert(entity)
			.values({ universeId: u1.id, kindId: SHIPPED_ENTITY_KIND_ID.place, name: 'A', slug });
		// Same slug, different universe: allowed.
		await expect(
			db
				.insert(entity)
				.values({ universeId: u2.id, kindId: SHIPPED_ENTITY_KIND_ID.place, name: 'B', slug })
		).resolves.not.toThrow();
		// Same slug, same universe again: rejected.
		await expectConstraintViolation(
			db
				.insert(entity)
				.values({ universeId: u1.id, kindId: SHIPPED_ENTITY_KIND_ID.place, name: 'A2', slug }),
			'entity_universe_slug_key'
		);
	});
});
