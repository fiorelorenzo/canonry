/**
 * LOR-1231: a relation type is a predicate, with characteristics a machine can reason with:
 * `inverse_of`, `symmetric`, `transitive`, `functional`, `temporal`, a domain and a range of
 * kinds, and an entity or a literal object. Nothing reasons over them yet; what this file owns
 * is that they are stored, that the combinations which contradict themselves are refused where
 * every writer meets them (the database), that the form's own validator agrees with the
 * database about which those are, and that a GM's predicate reaches canon only through the
 * proposal queue.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptRelationTypeProposal,
	closeDb,
	createEntityKind,
	entityKindIndexForUniverse,
	forkShippedRelationType,
	predicateShapeOf,
	proposalOutcomesForMetrics,
	proposeGmRelationType,
	relationTypesForUniverse,
	RelationTypeInvalidError,
	RelationTypeInverseUnavailableError,
	RelationTypeLabelConflictError,
	RelationTypeNotMergeableError,
	RelationTypeLiteralRangeError,
	RelationTypeProposalPendingError,
	mergeRelationTypes,
	widenRelationType,
	type Db,
	type GmPredicateInput
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import {
	mirrorCardinality,
	validatePredicate,
	type PredicateViolation
} from '../src/schema/predicate.js';
import { proposal } from '../src/schema/proposal.js';
import { claim } from '../src/schema/claim.js';
import { relationType } from '../src/schema/relation.js';
import { expectConstraintViolation, insertHomebrewUniverse, testDb, unique } from './helpers.js';

type NewType = typeof relationType.$inferInsert;

describe('predicate characteristics (LOR-1231)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function shipped(key: string) {
		const [row] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, key), isNull(relationType.universeId)))
			.limit(1);
		if (!row) throw new Error(`no shipped "${key}" predicate`);
		return row;
	}

	function newType(universeId: string, overrides: Partial<NewType> = {}): NewType {
		const label = unique('pred');
		return {
			universeId,
			label,
			inverseLabel: `${label} (inverse)`,
			cardinality: 'many_to_many',
			allowedFrom: ['character'],
			allowedTo: ['character'],
			...overrides
		};
	}

	describe('the shipped catalogue', () => {
		it('carries its characteristics: fifteen entity predicates, the statement predicate a fact becomes and the status an entry has', async () => {
			const all = await db.select().from(relationType).where(isNull(relationType.universeId));
			expect(
				all
					.filter((row) => row.objectKind === 'literal')
					.map((row) => row.key)
					.sort()
			).toEqual(['statement', 'status']);
			const rows = all.filter((row) => row.objectKind === 'entity');
			const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
			const flags = (key: string) => {
				const row = byKey[key];
				if (!row) throw new Error(`no shipped "${key}"`);
				return {
					symmetric: row.symmetric,
					transitive: row.transitive,
					functional: row.functional,
					temporal: row.temporal,
					selfInverse: row.inverseOf === row.id
				};
			};
			expect(rows).toHaveLength(15);
			expect(rows.every((row) => row.objectKind === 'entity' && row.valueType === null)).toBe(true);
			expect(flags('ally_of')).toEqual({
				symmetric: true,
				transitive: false,
				functional: false,
				temporal: true,
				selfInverse: true
			});
			expect(flags('part_of')).toEqual({
				symmetric: false,
				transitive: true,
				functional: true,
				temporal: true,
				selfInverse: false
			});
			expect(flags('located_in')).toMatchObject({ functional: true, temporal: true });
			// A birth does not end, so a parent, a birthplace and a place of death are not temporal.
			expect(flags('born_in')).toMatchObject({ functional: true, temporal: false });
			expect(flags('parent_of')).toEqual({
				symmetric: false,
				transitive: false,
				functional: false,
				temporal: false,
				selfInverse: false
			});
		});
	});

	// One row per way a predicate can contradict itself. `violation` is what the form's
	// validator says, `constraint` is what the database says; a case with no `constraint` is one
	// where several of the database's rules overlap and only "refused" is asserted.
	const refused: {
		name: string;
		shape: Partial<NewType>;
		violation: PredicateViolation;
		constraint?: string;
	}[] = [
		{
			name: 'a symmetric predicate whose inverse is another predicate',
			shape: { symmetric: true, inverseOf: '00000000-0000-4000-8000-0000000000aa' },
			violation: 'symmetricInverseOther',
			constraint: 'relation_type_symmetric_is_own_inverse'
		},
		{
			name: 'a symmetric predicate with a lopsided cardinality',
			shape: { symmetric: true, cardinality: 'one_to_many' },
			violation: 'symmetricCardinality',
			constraint: 'relation_type_symmetric_cardinality'
		},
		{
			name: 'a symmetric predicate whose two ends differ',
			shape: { symmetric: true, allowedTo: ['faction'] },
			violation: 'symmetricEnds',
			constraint: 'relation_type_symmetric_ends'
		},
		{
			name: 'a functional predicate whose subject takes many',
			shape: { functional: true, cardinality: 'one_to_many' },
			violation: 'functionalCardinality',
			constraint: 'relation_type_functional_cardinality'
		},
		{
			name: 'a literal predicate with a range',
			shape: {
				objectKind: 'literal',
				valueType: 'text',
				cardinality: 'many_to_one',
				allowedTo: ['character']
			},
			violation: 'literalHasRange',
			constraint: 'relation_type_literal_no_range'
		},
		{
			name: 'a literal predicate with no value type',
			shape: { objectKind: 'literal', cardinality: 'many_to_one', allowedTo: [] },
			violation: 'literalNeedsValueType',
			constraint: 'relation_type_literal_value_type'
		},
		{
			name: 'an entity predicate with a value type',
			shape: { valueType: 'text' },
			violation: 'entityHasValueType',
			constraint: 'relation_type_literal_value_type'
		},
		{
			name: 'a literal predicate with a cardinality that is not about its subject',
			shape: {
				objectKind: 'literal',
				valueType: 'text',
				cardinality: 'one_to_many',
				allowedTo: []
			},
			violation: 'literalCardinality',
			constraint: 'relation_type_literal_no_range'
		},
		{
			name: 'a functional literal predicate whose subject takes several values',
			shape: {
				objectKind: 'literal',
				valueType: 'text',
				cardinality: 'many_to_many',
				allowedTo: [],
				functional: true
			},
			violation: 'functionalCardinality',
			constraint: 'relation_type_functional_cardinality'
		},
		{
			name: 'a transitive literal predicate',
			shape: {
				objectKind: 'literal',
				valueType: 'text',
				cardinality: 'many_to_one',
				allowedTo: [],
				transitive: true
			},
			violation: 'literalTransitive',
			constraint: 'relation_type_literal_has_no_entity_characteristics'
		},
		{
			name: 'a transitive predicate whose range can never be a subject',
			shape: { transitive: true, allowedFrom: ['character'], allowedTo: ['place'] },
			violation: 'transitiveEnds',
			constraint: 'relation_type_transitive_chains'
		},
		{
			name: 'a domain naming a kind that does not exist',
			shape: { allowedFrom: ['no_such_kind'] },
			violation: 'unknownKind',
			constraint: 'relation_type_kinds_visible'
		}
	];

	const accepted: { name: string; shape: Partial<NewType> }[] = [
		{ name: 'no characteristics at all', shape: {} },
		{
			name: 'a functional literal predicate: one value per subject, such as a status',
			shape: {
				objectKind: 'literal',
				valueType: 'text',
				cardinality: 'many_to_one',
				allowedTo: [],
				functional: true,
				temporal: true
			}
		},
		{ name: 'a symmetric predicate', shape: { symmetric: true, temporal: true } },
		{
			name: 'a functional many-to-one predicate',
			shape: { functional: true, cardinality: 'many_to_one' }
		},
		{
			name: 'a transitive predicate that chains through the hierarchy (a tavern is a place)',
			shape: { transitive: true, allowedFrom: ['tavern'], allowedTo: ['place'] }
		},
		{
			name: 'a literal predicate',
			shape: {
				objectKind: 'literal',
				valueType: 'number',
				cardinality: 'many_to_one',
				allowedFrom: ['character'],
				allowedTo: [],
				temporal: true
			}
		}
	];

	/** The form's view of a row, for `validatePredicate`. */
	function shapeOf(row: NewType) {
		return predicateShapeOf({
			cardinality: row.cardinality,
			objectKind: row.objectKind ?? 'entity',
			valueType: row.valueType ?? null,
			allowedFrom: row.allowedFrom,
			allowedTo: row.allowedTo,
			symmetric: row.symmetric ?? false,
			transitive: row.transitive ?? false,
			functional: row.functional ?? false,
			temporal: row.temporal ?? false,
			inverseOfTypeId: row.inverseOf ?? null
		});
	}

	describe('the database and the form agree on what contradicts itself', () => {
		it.each(refused)('refuses $name', async ({ shape, violation, constraint }) => {
			const owner = await insertHomebrewUniverse(db);
			await createEntityKind(db, owner.id, { label: 'Tavern', parentKey: 'place' });
			const row = newType(owner.id, shape);
			const kinds = await entityKindIndexForUniverse(db, owner.id);

			expect(validatePredicate(shapeOf(row), kinds)).toContain(violation);
			if (constraint) {
				await expectConstraintViolation(db.insert(relationType).values(row), constraint);
			} else {
				await expect(db.insert(relationType).values(row)).rejects.toThrow();
			}
		});

		it.each(accepted)('takes $name', async ({ shape }) => {
			const owner = await insertHomebrewUniverse(db);
			await createEntityKind(db, owner.id, { label: 'Tavern', parentKey: 'place' });
			const row = newType(owner.id, shape);
			const kinds = await entityKindIndexForUniverse(db, owner.id);

			expect(validatePredicate(shapeOf(row), kinds)).toEqual([]);
			const [created] = await db.insert(relationType).values(row).returning();
			expect(created).toBeDefined();
		});

		it('refuses a kind that only another universe has', async () => {
			const mine = await insertHomebrewUniverse(db);
			const theirs = await insertHomebrewUniverse(db);
			await createEntityKind(db, theirs.id, { label: 'Zorg Hold', parentKey: 'place' });
			const row = newType(mine.id, { allowedFrom: ['zorg_hold'] });

			expect(
				validatePredicate(shapeOf(row), await entityKindIndexForUniverse(db, mine.id))
			).toContain('unknownKind');
			await expectConstraintViolation(
				db.insert(relationType).values(row),
				'relation_type_kinds_visible'
			);
		});

		it('fills in the inverse of a symmetric predicate, which is itself', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [created] = await db
				.insert(relationType)
				.values(newType(owner.id, { symmetric: true }))
				.returning();
			expect(created?.inverseOf).toBe(created?.id);
		});

		it('refuses a predicate that is its own inverse without being symmetric', async () => {
			const owner = await insertHomebrewUniverse(db);
			const id = crypto.randomUUID();
			await expectConstraintViolation(
				db.insert(relationType).values(newType(owner.id, { id, inverseOf: id })),
				'relation_type_symmetric_is_own_inverse'
			);
		});

		it('asks for a domain and, for an entity predicate, a range', () => {
			const kinds = { has: () => true, isUnder: () => false } as never;
			const violations = validatePredicate(
				{
					cardinality: 'many_to_many',
					objectKind: 'entity',
					valueType: null,
					allowedFrom: [],
					allowedTo: [],
					symmetric: false,
					transitive: false,
					functional: false,
					temporal: false,
					inverse: 'none'
				},
				kinds
			);
			expect(violations).toEqual(['domainEmpty', 'rangeEmpty']);
		});
	});

	describe('an inverse swaps domain and range and reverses the cardinality', () => {
		/** Writes `first` and a partner that names it, in one transaction, as a pair is written. */
		async function writePair(
			universeId: string,
			first: Partial<NewType>,
			second: Partial<NewType>
		) {
			return db.transaction(async (tx) => {
				const [a] = await tx.insert(relationType).values(newType(universeId, first)).returning();
				const [b] = await tx
					.insert(relationType)
					.values(newType(universeId, { ...second, inverseOf: a!.id }))
					.returning();
				await tx.update(relationType).set({ inverseOf: b!.id }).where(eq(relationType.id, a!.id));
				return [a!, b!] as const;
			});
		}

		const guards: Partial<NewType> = {
			cardinality: 'one_to_many',
			allowedFrom: ['character'],
			allowedTo: ['place']
		};
		const guardedBy: Partial<NewType> = {
			cardinality: 'many_to_one',
			allowedFrom: ['place'],
			allowedTo: ['character']
		};

		it('takes a coherent pair', async () => {
			const owner = await insertHomebrewUniverse(db);
			await expect(writePair(owner.id, guards, guardedBy)).resolves.toBeDefined();
		});

		it('refuses a pair whose ends are not swapped', async () => {
			const owner = await insertHomebrewUniverse(db);
			// A pair is judged when its transaction commits, and that error reaches the caller as
			// the driver's own, not wrapped by drizzle, so the constraint is on the error itself.
			await expect(
				writePair(owner.id, guards, { ...guardedBy, allowedFrom: ['faction'] })
			).rejects.toMatchObject({ constraint_name: 'relation_type_inverse_ends' });
		});

		it('refuses a pair whose cardinality is not reversed', async () => {
			const owner = await insertHomebrewUniverse(db);
			await expect(
				writePair(owner.id, guards, { ...guardedBy, cardinality: 'one_to_many' })
			).rejects.toMatchObject({ constraint_name: 'relation_type_inverse_cardinality' });
		});

		it('refuses to widen one half of a pair on its own, and widens both through widenRelationType', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [a, b] = await writePair(owner.id, guards, guardedBy);
			await expectConstraintViolation(
				db
					.update(relationType)
					.set({ allowedTo: ['place', 'item'] })
					.where(eq(relationType.id, a.id)),
				'relation_type_inverse_ends'
			);
			const widened = await widenRelationType(db, owner.id, a.id, { addTo: ['item'] });
			expect([...widened.allowedTo].sort()).toEqual(['item', 'place']);
			const [partner] = await db.select().from(relationType).where(eq(relationType.id, b.id));
			expect([...partner!.allowedFrom].sort()).toEqual(['item', 'place']);
			expect(partner!.allowedTo).toEqual(['character']);
		});

		it('says so in the validator, before the database does', async () => {
			const owner = await insertHomebrewUniverse(db);
			const kinds = await entityKindIndexForUniverse(db, owner.id);
			const shape = (partner: Partial<NewType>) => ({
				...predicateShapeOf({
					cardinality: 'one_to_many',
					objectKind: 'entity',
					valueType: null,
					allowedFrom: ['character'],
					allowedTo: ['place'],
					symmetric: false,
					transitive: false,
					functional: false,
					temporal: false,
					inverseOfTypeId: 'partner',
					inversePartner: {
						cardinality: partner.cardinality ?? 'many_to_one',
						allowedFrom: partner.allowedFrom ?? [],
						allowedTo: partner.allowedTo ?? []
					}
				})
			});
			expect(validatePredicate(shape(guardedBy), kinds)).toEqual([]);
			expect(validatePredicate(shape({ ...guardedBy, allowedFrom: ['faction'] }), kinds)).toEqual([
				'inverseEnds'
			]);
			expect(
				validatePredicate(shape({ ...guardedBy, cardinality: 'many_to_many' }), kinds)
			).toEqual(['inverseCardinality']);
			// one_to_one and many_to_many are their own mirror.
			expect(mirrorCardinality('one_to_one')).toBe('one_to_one');
			expect(mirrorCardinality('many_to_many')).toBe('many_to_many');
		});

		it('refuses an incoherent pair before it is a proposal', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [existing] = await db
				.insert(relationType)
				.values(newType(owner.id, guards))
				.returning();
			const error = await proposeGmRelationType(db, {
				universeId: owner.id,
				userId: owner.ownerUserId,
				locale: 'en',
				label: unique('guarded'),
				inverseLabel: 'guards',
				cardinality: 'many_to_many',
				objectKind: 'entity',
				valueType: null,
				allowedFrom: ['place'],
				allowedTo: ['character'],
				symmetric: false,
				transitive: false,
				functional: false,
				temporal: false,
				inverseOfTypeId: existing!.id,
				why: 'x'
			}).catch((e: unknown) => e);
			expect(error).toBeInstanceOf(RelationTypeInvalidError);
			expect((error as RelationTypeInvalidError).violations).toEqual(['inverseCardinality']);
		});
	});

	describe('inverse_of pairs are mutual', () => {
		it('takes a pair written as two rows in one transaction', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [a, b] = await db.transaction(async (tx) => {
				const [first] = await tx.insert(relationType).values(newType(owner.id)).returning();
				const [second] = await tx
					.insert(relationType)
					.values(newType(owner.id, { inverseOf: first!.id }))
					.returning();
				await tx
					.update(relationType)
					.set({ inverseOf: second!.id })
					.where(eq(relationType.id, first!.id));
				return [first!, second!];
			});
			const [reloaded] = await db.select().from(relationType).where(eq(relationType.id, a.id));
			expect(reloaded?.inverseOf).toBe(b.id);
		});

		it('refuses a predicate that names an inverse which does not name it back', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [first] = await db.insert(relationType).values(newType(owner.id)).returning();
			await expectConstraintViolation(
				db.insert(relationType).values(newType(owner.id, { inverseOf: first!.id })),
				'relation_type_inverse_mutual'
			);
		});

		it('refuses an inverse from another scope', async () => {
			const owner = await insertHomebrewUniverse(db);
			const owns = await shipped('owns');
			await expectConstraintViolation(
				db.insert(relationType).values(newType(owner.id, { inverseOf: owns.id })),
				'relation_type_inverse_scope'
			);
		});

		it('refuses to un-pair one half and leave the other pointing at it', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [first, second] = await db.transaction(async (tx) => {
				const [a] = await tx.insert(relationType).values(newType(owner.id)).returning();
				const [b] = await tx
					.insert(relationType)
					.values(newType(owner.id, { inverseOf: a!.id }))
					.returning();
				await tx.update(relationType).set({ inverseOf: b!.id }).where(eq(relationType.id, a!.id));
				return [a!, b!];
			});
			await expectConstraintViolation(
				db.update(relationType).set({ inverseOf: null }).where(eq(relationType.id, first.id)),
				'relation_type_inverse_mutual'
			);
			// Both halves are untouched by the refused write.
			const rows = await db
				.select({ id: relationType.id, inverseOf: relationType.inverseOf })
				.from(relationType)
				.where(eq(relationType.universeId, owner.id));
			expect(Object.fromEntries(rows.map((r) => [r.id, r.inverseOf]))).toEqual({
				[first.id]: second.id,
				[second.id]: first.id
			});
		});

		it('leaves the other half of a pair standing alone when one is merged away', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [first, second] = await db.transaction(async (tx) => {
				const [a] = await tx.insert(relationType).values(newType(owner.id)).returning();
				const [b] = await tx
					.insert(relationType)
					.values(newType(owner.id, { inverseOf: a!.id }))
					.returning();
				await tx.update(relationType).set({ inverseOf: b!.id }).where(eq(relationType.id, a!.id));
				return [a!, b!];
			});
			const [target] = await db.insert(relationType).values(newType(owner.id)).returning();
			await mergeRelationTypes(db, owner.id, { fromTypeId: first.id, intoTypeId: target!.id });
			const [left] = await db.select().from(relationType).where(eq(relationType.id, second.id));
			expect(left?.inverseOf).toBeNull();
		});
	});

	describe('a literal predicate', () => {
		async function literalType(universeId: string) {
			const [row] = await db
				.insert(relationType)
				.values(
					newType(universeId, {
						objectKind: 'literal',
						valueType: 'text',
						cardinality: 'many_to_one',
						allowedTo: []
					})
				)
				.returning();
			return row!;
		}

		async function entityIn(universeId: string, name: string) {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name,
					slug: unique(name),
					aliases: [],
					body: `${name}.`
				})
				.returning({ id: entity.id });
			return row!.id;
		}

		it('can never type a relation between two entries', async () => {
			const owner = await insertHomebrewUniverse(db);
			const literal = await literalType(owner.id);
			const from = await entityIn(owner.id, 'Aldric');
			const to = await entityIn(owner.id, 'Sennah');
			await expectConstraintViolation(
				db.insert(claim).values({
					universeId: owner.id,
					predicateId: literal.id,
					subjectEntityId: from,
					objectEntityId: to,
					sourceKind: 'gm',
					authorKind: 'human'
				}),
				'claim_object_matches_predicate'
			);
		});

		it('is not offered to the resolver as a label a relation could match', async () => {
			const owner = await insertHomebrewUniverse(db);
			const literal = await literalType(owner.id);
			const offered = await relationTypesForUniverse(db, owner.id);
			expect(offered.some((row) => row.id === literal.id)).toBe(false);
			expect(offered.some((row) => row.key === 'owns')).toBe(true);
		});

		it('has no range to widen, and says so with a typed error rather than a constraint', async () => {
			const owner = await insertHomebrewUniverse(db);
			const literal = await literalType(owner.id);
			await expect(
				widenRelationType(db, owner.id, literal.id, { addTo: ['place'] })
			).rejects.toBeInstanceOf(RelationTypeLiteralRangeError);
			const widened = await widenRelationType(db, owner.id, literal.id, { addFrom: ['faction'] });
			expect([...widened.allowedFrom].sort()).toEqual(['character', 'faction']);
			expect(widened.allowedTo).toEqual([]);
		});

		it('cannot be the target of a merge', async () => {
			const owner = await insertHomebrewUniverse(db);
			const literal = await literalType(owner.id);
			const [plain] = await db.insert(relationType).values(newType(owner.id)).returning();
			await expect(
				mergeRelationTypes(db, owner.id, { fromTypeId: plain!.id, intoTypeId: literal.id })
			).rejects.toBeInstanceOf(RelationTypeNotMergeableError);
		});

		it('is not what a predicate used by relations can turn into', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [plain] = await db.insert(relationType).values(newType(owner.id)).returning();
			await db.insert(claim).values({
				universeId: owner.id,
				predicateId: plain!.id,
				subjectEntityId: await entityIn(owner.id, 'Aldric'),
				objectEntityId: await entityIn(owner.id, 'Sennah'),
				sourceKind: 'gm',
				authorKind: 'human'
			});
			await expectConstraintViolation(
				db
					.update(relationType)
					.set({
						objectKind: 'literal',
						valueType: 'text',
						cardinality: 'many_to_one',
						allowedTo: []
					})
					.where(eq(relationType.id, plain!.id)),
				'relation_type_object_kind_frozen'
			);
		});
	});

	describe('widening and forking keep a predicate consistent', () => {
		it('widens both ends of a symmetric predicate, since they are one set', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [created] = await db
				.insert(relationType)
				.values(newType(owner.id, { symmetric: true }))
				.returning();
			const widened = await widenRelationType(db, owner.id, created!.id, { addFrom: ['faction'] });
			expect([...widened.allowedFrom].sort()).toEqual(['character', 'faction']);
			expect([...widened.allowedTo].sort()).toEqual(['character', 'faction']);
		});

		it('forks a shipped predicate with its characteristics, symmetric ones as their own inverse', async () => {
			const owner = await insertHomebrewUniverse(db);
			const ally = await shipped('ally_of');
			const fork = await forkShippedRelationType(db, owner.id, ally.id, { addTo: ['item'] });
			expect(fork).toMatchObject({ symmetric: true, temporal: true, objectKind: 'entity' });
			expect(fork.inverseOf).toBe(fork.id);
			expect([...fork.allowedFrom].sort()).toEqual([...fork.allowedTo].sort());
			expect(fork.allowedFrom).toContain('item');

			const part = await shipped('part_of');
			const partFork = await forkShippedRelationType(db, owner.id, part.id, { addFrom: ['item'] });
			expect(partFork).toMatchObject({ transitive: true, functional: true, temporal: true });
		});
	});

	describe('a GM proposes a predicate', () => {
		function input(universeId: string, userId: string, overrides: Partial<GmPredicateInput> = {}) {
			const label = unique('serves');
			return {
				universeId,
				userId,
				locale: 'en',
				label,
				inverseLabel: `${label} by`,
				cardinality: 'many_to_one',
				objectKind: 'entity',
				valueType: null,
				allowedFrom: ['character'],
				allowedTo: ['faction'],
				symmetric: false,
				transitive: false,
				functional: true,
				temporal: true,
				inverseOfTypeId: null,
				why: 'Aldric serves the Watch, and I want that said once.',
				...overrides
			} satisfies GmPredicateInput;
		}

		it('writes a pending proposal and nothing in the catalogue until it is accepted', async () => {
			const owner = await insertHomebrewUniverse(db);
			const request = input(owner.id, owner.ownerUserId);
			const { proposalId } = await proposeGmRelationType(db, request);

			const [row] = await db.select().from(proposal).where(eq(proposal.id, proposalId));
			expect(row).toMatchObject({
				kind: 'relation_type_new',
				trigger: 'manual',
				outcome: 'pending',
				authorKind: 'human',
				rationale: request.why
			});
			const before = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.universeId, owner.id), eq(relationType.label, request.label)));
			expect(before).toEqual([]);

			await acceptRelationTypeProposal(db, { proposalId, decidedBy: owner.ownerUserId });
			const [created] = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.universeId, owner.id), eq(relationType.label, request.label)));
			expect(created).toMatchObject({
				label: request.label,
				inverseLabel: request.inverseLabel,
				cardinality: 'many_to_one',
				allowedFrom: ['character'],
				allowedTo: ['faction'],
				functional: true,
				temporal: true,
				symmetric: false,
				transitive: false,
				objectKind: 'entity',
				valueType: null,
				inverseOf: null
			});
			const [decided] = await db.select().from(proposal).where(eq(proposal.id, proposalId));
			expect(decided?.outcome).toBe('accepted');
		});

		it('creates a literal predicate with a value type and no range', async () => {
			const owner = await insertHomebrewUniverse(db);
			const request = input(owner.id, owner.ownerUserId, {
				objectKind: 'literal',
				valueType: 'text',
				cardinality: 'many_to_one',
				allowedTo: [],
				functional: false
			});
			const { proposalId } = await proposeGmRelationType(db, request);
			await acceptRelationTypeProposal(db, { proposalId, decidedBy: owner.ownerUserId });
			const [created] = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.universeId, owner.id), eq(relationType.label, request.label)));
			expect(created).toMatchObject({ objectKind: 'literal', valueType: 'text', allowedTo: [] });
		});

		it('creates a symmetric predicate as its own inverse, wording it the same both ways', async () => {
			const owner = await insertHomebrewUniverse(db);
			const request = input(owner.id, owner.ownerUserId, {
				symmetric: true,
				functional: false,
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['character'],
				inverseLabel: 'something else'
			});
			const { proposalId } = await proposeGmRelationType(db, request);
			await acceptRelationTypeProposal(db, { proposalId, decidedBy: owner.ownerUserId });
			const [created] = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.universeId, owner.id), eq(relationType.label, request.label)));
			expect(created?.symmetric).toBe(true);
			expect(created?.inverseOf).toBe(created?.id);
			expect(created?.inverseLabel).toBe(request.label);
		});

		it('creates a pair: the new predicate and the one it is the inverse of point at each other', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [existing] = await db
				.insert(relationType)
				.values(newType(owner.id, { cardinality: 'one_to_many', allowedTo: ['item'] }))
				.returning();
			const request = input(owner.id, owner.ownerUserId, {
				cardinality: 'many_to_one',
				allowedFrom: ['item'],
				allowedTo: ['character'],
				functional: false,
				inverseOfTypeId: existing!.id
			});
			const { proposalId } = await proposeGmRelationType(db, request);
			await acceptRelationTypeProposal(db, { proposalId, decidedBy: owner.ownerUserId });

			const [created] = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.universeId, owner.id), eq(relationType.label, request.label)));
			const [partner] = await db
				.select()
				.from(relationType)
				.where(eq(relationType.id, existing!.id));
			expect(created?.inverseOf).toBe(existing!.id);
			expect(partner?.inverseOf).toBe(created?.id);
		});

		it('refuses a contradictory predicate before it is a proposal', async () => {
			const owner = await insertHomebrewUniverse(db);
			const request = input(owner.id, owner.ownerUserId, {
				symmetric: true,
				cardinality: 'one_to_many',
				allowedTo: ['faction']
			});
			const error = await proposeGmRelationType(db, request).catch((e: unknown) => e);
			expect(error).toBeInstanceOf(RelationTypeInvalidError);
			expect((error as RelationTypeInvalidError).violations).toEqual(
				expect.arrayContaining(['symmetricCardinality', 'symmetricEnds'])
			);
			const rows = await db.select().from(proposal).where(eq(proposal.universeId, owner.id));
			expect(rows).toEqual([]);
		});

		it('refuses an inverse that is shipped, literal or already paired', async () => {
			const owner = await insertHomebrewUniverse(db);
			const owns = await shipped('owns');
			await expect(
				proposeGmRelationType(db, input(owner.id, owner.ownerUserId, { inverseOfTypeId: owns.id }))
			).rejects.toBeInstanceOf(RelationTypeInverseUnavailableError);
			await expect(
				proposeGmRelationType(
					db,
					input(owner.id, owner.ownerUserId, { inverseOfTypeId: crypto.randomUUID() })
				)
			).rejects.toBeInstanceOf(RelationTypeInverseUnavailableError);
		});

		it('refuses a label the universe already has or already has waiting', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [existing] = await db.insert(relationType).values(newType(owner.id)).returning();
			await expect(
				proposeGmRelationType(db, input(owner.id, owner.ownerUserId, { label: existing!.label }))
			).rejects.toBeInstanceOf(RelationTypeLabelConflictError);

			const request = input(owner.id, owner.ownerUserId);
			await proposeGmRelationType(db, request);
			await expect(
				proposeGmRelationType(db, { ...request, label: request.label.toUpperCase() })
			).rejects.toBeInstanceOf(RelationTypeProposalPendingError);
		});

		it('takes another gender of words already waiting for them, and an opposite for new', async () => {
			const owner = await insertHomebrewUniverse(db);
			const asked = (label: string) =>
				proposeGmRelationType(db, input(owner.id, owner.ownerUserId, { label }));
			await asked('proprietario di');
			await expect(asked('proprietaria di')).rejects.toBeInstanceOf(
				RelationTypeProposalPendingError
			);
			await expect(asked('proprietà di')).resolves.toBeDefined();
		});

		it('judges the proposal again at accept: an inverse that has gone is refused and nothing is written', async () => {
			const owner = await insertHomebrewUniverse(db);
			const [partner] = await db.insert(relationType).values(newType(owner.id)).returning();
			const request = input(owner.id, owner.ownerUserId, {
				cardinality: 'many_to_many',
				functional: false,
				allowedFrom: ['character'],
				allowedTo: ['character'],
				inverseOfTypeId: partner!.id
			});
			const { proposalId } = await proposeGmRelationType(db, request);
			await db.delete(relationType).where(eq(relationType.id, partner!.id));

			await expect(
				acceptRelationTypeProposal(db, { proposalId, decidedBy: owner.ownerUserId })
			).rejects.toBeInstanceOf(RelationTypeInverseUnavailableError);
			const [still] = await db.select().from(proposal).where(eq(proposal.id, proposalId));
			expect(still?.outcome).toBe('pending');
			const made = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.universeId, owner.id), eq(relationType.label, request.label)));
			expect(made).toEqual([]);
		});

		it('refuses, and writes nothing, when its label was taken between propose and accept', async () => {
			const owner = await insertHomebrewUniverse(db);
			const request = input(owner.id, owner.ownerUserId);
			const { proposalId } = await proposeGmRelationType(db, request);
			// Someone else's accept wins the label with a different shape: a value predicate.
			await db.insert(relationType).values(
				newType(owner.id, {
					label: request.label,
					objectKind: 'literal',
					valueType: 'text',
					cardinality: 'many_to_one',
					allowedTo: []
				})
			);
			await expect(
				acceptRelationTypeProposal(db, { proposalId, decidedBy: owner.ownerUserId })
			).rejects.toBeInstanceOf(RelationTypeLabelConflictError);
			const [still] = await db.select().from(proposal).where(eq(proposal.id, proposalId));
			expect(still?.outcome).toBe('pending');
		});

		it("also refuses a GM's own predicate that lost the label to an ordinary entity predicate", async () => {
			const owner = await insertHomebrewUniverse(db);
			const request = input(owner.id, owner.ownerUserId, {
				symmetric: true,
				functional: false,
				cardinality: 'many_to_many',
				allowedTo: ['character']
			});
			const { proposalId } = await proposeGmRelationType(db, request);
			await db.insert(relationType).values(newType(owner.id, { label: request.label }));
			await expect(
				acceptRelationTypeProposal(db, { proposalId, decidedBy: owner.ownerUserId })
			).rejects.toBeInstanceOf(RelationTypeLabelConflictError);
		});

		it("still takes the import resolver's own patch, as the plain entity predicate it always created", async () => {
			const owner = await insertHomebrewUniverse(db);
			const label = unique('fears');
			const [row] = await db
				.insert(proposal)
				.values({
					universeId: owner.id,
					trigger: 'import',
					kind: 'relation_type_new',
					patch: {
						kind: 'relation_type_new',
						dedupKey: label,
						label,
						inverseLabel: `${label} by`,
						cardinality: 'one_to_many',
						allowedFrom: ['character'],
						allowedTo: ['character', 'faction'],
						relations: []
					},
					rationale: 'resolver',
					evidence: {},
					outcome: 'pending'
				})
				.returning();
			await acceptRelationTypeProposal(db, { proposalId: row!.id, decidedBy: owner.ownerUserId });
			const [created] = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.universeId, owner.id), eq(relationType.label, label)));
			expect(created).toMatchObject({
				symmetric: false,
				transitive: false,
				functional: false,
				temporal: false,
				objectKind: 'entity',
				valueType: null,
				inverseOf: null
			});
		});

		it('is not counted in the accept rate, which measures what a model proposed', async () => {
			const owner = await insertHomebrewUniverse(db);
			const { proposalId } = await proposeGmRelationType(db, input(owner.id, owner.ownerUserId));
			await acceptRelationTypeProposal(db, { proposalId, decidedBy: owner.ownerUserId });
			const rows = await proposalOutcomesForMetrics(db, { universeId: owner.id, sinceDays: 0 });
			expect(rows).toEqual([]);
		});
	});
});
