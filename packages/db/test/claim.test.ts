/**
 * LOR-1233: the claim table. What a claim is, what it must satisfy, and how it is read back.
 *
 * The rules a claim has to satisfy live twice on purpose: `validateClaim` (the same rules as
 * codes a form or a tool can explain) and `claim_check_trigger` (the backstop for every other
 * writer). The walk below puts every violation code through both and holds them to agree, so a
 * rule added to one and not the other fails here and not as a 500.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	claimWithSource,
	closeDb,
	createEntityKind,
	createProposalPlan,
	entityKindIndexForUniverse,
	factsForEntity,
	mergeRelationTypes,
	relationsFor,
	RelationTypeMergeNotAdmittedError,
	RelationTypeNotMergeableError,
	revealClaimLive,
	undoAcceptedProposal,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { validateClaim, type ClaimViolation } from '../src/schema/claim-rules.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID, type ShippedEntityKind } from '../src/schema/entity-kind.js';
import { revelation } from '../src/schema/players.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import {
	expectConstraintViolation,
	insertFact,
	insertHomebrewUniverse,
	testDb,
	unique
} from './helpers.js';

describe('claim', () => {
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
			.where(
				and(
					eq(relationType.key, key),
					eq(relationType.objectKind, key === 'statement' ? 'literal' : 'entity')
				)
			)
			.limit(1);
		if (!row || row.universeId !== null) throw new Error(`no shipped "${key}" predicate`);
		return row;
	}

	async function entityOf(universeId: string, kind: ShippedEntityKind | string, name: string) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId:
					kind in SHIPPED_ENTITY_KIND_ID ? SHIPPED_ENTITY_KIND_ID[kind as ShippedEntityKind] : kind,
				name,
				slug: unique(name.toLowerCase().replace(/ /g, '-'))
			})
			.returning();
		if (!row) throw new Error('entity insert returned no row');
		return row;
	}

	async function revisionOf(universeId: string, entityId: string, body: string) {
		const [row] = await db
			.insert(revision)
			.values({ universeId, entityId, authorKind: 'human', name: 'x', aliases: [], body })
			.returning();
		if (!row) throw new Error('revision insert returned no row');
		return row;
	}

	describe('what a claim carries', () => {
		it('resolves a span to the exact sentence it was read from', async () => {
			const u = await insertHomebrewUniverse(db);
			const wizard = await entityOf(u.id, 'character', 'Old Wizard');
			const body =
				'The old wizard lives in the tower. He guards an ancient tome. Nobody has seen him in years.';
			const sentence = 'He guards an ancient tome.';
			const spanStart = body.indexOf(sentence);
			const rev = await revisionOf(u.id, wizard.id, body);
			const fact = await insertFact(db, {
				universeId: u.id,
				entityId: wizard.id,
				statement: 'The wizard guards an ancient tome.',
				sourceRevisionId: rev.id,
				spanStart,
				spanEnd: spanStart + sentence.length,
				authorKind: 'human'
			});

			const resolved = await claimWithSource(db, fact.id);
			expect(resolved).toMatchObject({
				sourceExcerpt: sentence,
				objectLiteral: { value: 'The wizard guards an ancient tome.' },
				predicateKey: 'statement',
				sourceKind: 'reading',
				status: 'active'
			});
			// A fact is what the entry page lists: a value with its sentence.
			const facts = await factsForEntity(db, wizard.id);
			expect(facts).toHaveLength(1);
			expect(facts[0]).toMatchObject({ id: fact.id, sourceExcerpt: sentence });
		});

		it('reads an astral character as one code unit pair, the way the copilot wrote the span', async () => {
			const u = await insertHomebrewUniverse(db);
			const e = await entityOf(u.id, 'character', 'Dragon Friend');
			const body = '\u{1F409} flies. Then it lands.';
			const spanStart = body.indexOf('Then');
			const rev = await revisionOf(u.id, e.id, body);
			const fact = await insertFact(db, {
				universeId: u.id,
				entityId: e.id,
				statement: 'It lands.',
				sourceRevisionId: rev.id,
				spanStart,
				spanEnd: body.length,
				authorKind: 'human'
			});
			expect((await claimWithSource(db, fact.id))?.sourceExcerpt).toBe('Then it lands.');
		});

		it('refuses a span whose end does not come after its start, or half a span', async () => {
			const u = await insertHomebrewUniverse(db);
			const e = await entityOf(u.id, 'character', 'X');
			const rev = await revisionOf(u.id, e.id, 'Some body text.');
			const statement = await shipped('statement');
			const base = {
				universeId: u.id,
				subjectEntityId: e.id,
				predicateId: statement.id,
				objectLiteral: { value: 'Bad span' },
				sourceKind: 'reading' as const,
				authorKind: 'human' as const
			};
			await expectConstraintViolation(
				db.insert(claim).values({ ...base, sourceRevisionId: rev.id, spanStart: 5, spanEnd: 5 }),
				'claim_span_valid'
			);
			await expectConstraintViolation(
				db.insert(claim).values({ ...base, sourceRevisionId: rev.id, spanStart: 5 }),
				'claim_span_valid'
			);
			// A reading is the reading of a sentence, so it has one.
			await expectConstraintViolation(db.insert(claim).values(base), 'claim_reading_has_span');
		});

		it('holds exactly one object, an entry or a value', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'faction', 'B');
			const memberOf = await shipped('member_of');
			await expectConstraintViolation(
				db.insert(claim).values({
					universeId: u.id,
					subjectEntityId: a.id,
					predicateId: memberOf.id,
					objectEntityId: b.id,
					objectLiteral: { value: 'both' },
					sourceKind: 'gm',
					authorKind: 'human'
				}),
				'claim_one_object'
			);
			const statement = await shipped('statement');
			await expectConstraintViolation(
				db.insert(claim).values({
					universeId: u.id,
					subjectEntityId: a.id,
					predicateId: statement.id,
					objectEntityId: b.id,
					objectLiteral: { value: 'both' },
					sourceKind: 'gm',
					authorKind: 'human'
				}),
				'claim_object_matches_predicate'
			);
		});

		it('ties a source to the author it can have: a GM is human, an accepted proposal is ai_accepted', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'faction', 'B');
			const memberOf = await shipped('member_of');
			const edge = {
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId: memberOf.id,
				objectEntityId: b.id
			};
			await expectConstraintViolation(
				db.insert(claim).values({ ...edge, sourceKind: 'gm', authorKind: 'ai_accepted' }),
				'claim_gm_is_human'
			);
			await expectConstraintViolation(
				db.insert(claim).values({ ...edge, sourceKind: 'proposal', authorKind: 'human' }),
				'claim_proposal_is_ai_accepted'
			);
			await expectConstraintViolation(
				db.insert(claim).values({ ...edge, sourceKind: 'import', authorKind: 'human' }),
				'claim_proposal_is_ai_accepted'
			);
		});
	});

	describe('said in two places', () => {
		it('stores one claim per source and a reader sees one relationship', async () => {
			const u = await insertHomebrewUniverse(db);
			const sennah = await entityOf(u.id, 'character', 'Sennah');
			const watch = await entityOf(u.id, 'faction', 'The Watch');
			const memberOf = await shipped('member_of');
			const edge = {
				universeId: u.id,
				subjectEntityId: sennah.id,
				predicateId: memberOf.id,
				objectEntityId: watch.id
			};
			await db.insert(claim).values({ ...edge, sourceKind: 'gm', authorKind: 'human' });
			await db.insert(claim).values({ ...edge, sourceKind: 'proposal', authorKind: 'ai_accepted' });
			await expectConstraintViolation(
				db.insert(claim).values({ ...edge, sourceKind: 'gm', authorKind: 'human' }),
				'claim_entity_active_key'
			);

			const rows = await db.select().from(claim).where(eq(claim.universeId, u.id));
			expect(rows.map((row) => row.sourceKind).sort()).toEqual(['gm', 'proposal']);
			expect(await relationsFor(db, sennah.id)).toHaveLength(1);
			expect(await relationsFor(db, watch.id)).toHaveLength(1);
		});

		it('lets a retracted claim be said again', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'faction', 'B');
			const memberOf = await shipped('member_of');
			const edge = {
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId: memberOf.id,
				objectEntityId: b.id,
				sourceKind: 'gm' as const,
				authorKind: 'human' as const
			};
			await db.insert(claim).values({ ...edge, status: 'retracted' });
			await db.insert(claim).values(edge);
			// A retracted claim is not the graph.
			expect(await relationsFor(db, a.id)).toHaveLength(1);
		});

		it('keeps two sentences that say the same thing as two facts, and refuses the same sentence twice', async () => {
			const u = await insertHomebrewUniverse(db);
			const e = await entityOf(u.id, 'character', 'A');
			const rev = await revisionOf(u.id, e.id, 'It rains. It rains.');
			const fact = (spanStart: number, spanEnd: number) =>
				insertFact(db, {
					universeId: u.id,
					entityId: e.id,
					statement: 'It rains.',
					sourceRevisionId: rev.id,
					spanStart,
					spanEnd,
					authorKind: 'human'
				});
			await fact(0, 9);
			await fact(10, 19);
			await expect(fact(0, 9)).rejects.toMatchObject({
				cause: expect.objectContaining({ constraint_name: 'claim_literal_active_key' })
			});
		});
	});

	describe('what a claim must satisfy', () => {
		/** Every violation, as the claim that commits it and the constraint the database names. */
		const CASES: Array<{
			code: ClaimViolation;
			constraint: string;
			build: (ctx: Fixture) => {
				predicateId: string;
				subject: string;
				objectEntity?: string;
				objectLiteral?: { value: string | number | boolean };
			};
		}> = [
			{
				code: 'subjectNotInDomain',
				constraint: 'claim_subject_in_domain',
				// `member of` takes a character; an item is not one.
				build: (c) => ({ predicateId: c.memberOf, subject: c.item, objectEntity: c.faction })
			},
			{
				code: 'objectNotInRange',
				constraint: 'claim_object_in_range',
				build: (c) => ({ predicateId: c.memberOf, subject: c.character, objectEntity: c.place })
			},
			{
				code: 'objectKindMismatch',
				constraint: 'claim_object_matches_predicate',
				build: (c) => ({
					predicateId: c.memberOf,
					subject: c.character,
					objectLiteral: { value: 'x' }
				})
			},
			{
				code: 'valueTypeMismatch',
				constraint: 'claim_value_type',
				build: (c) => ({
					predicateId: c.statement,
					subject: c.character,
					objectLiteral: { value: 7 }
				})
			},
			{
				code: 'valueTypeMismatch',
				constraint: 'claim_value_type',
				build: (c) => ({
					predicateId: c.age,
					subject: c.character,
					objectLiteral: { value: 'old' }
				})
			}
		];

		interface Fixture {
			universeId: string;
			character: string;
			item: string;
			faction: string;
			place: string;
			memberOf: string;
			statement: string;
			age: string;
		}

		async function fixture(): Promise<Fixture> {
			const u = await insertHomebrewUniverse(db);
			const [age] = await db
				.insert(relationType)
				.values({
					universeId: u.id,
					label: unique('age'),
					inverseLabel: 'age',
					cardinality: 'many_to_one',
					allowedFrom: ['character'],
					allowedTo: [],
					objectKind: 'literal',
					valueType: 'number'
				})
				.returning();
			if (!age) throw new Error('predicate insert returned no row');
			return {
				universeId: u.id,
				character: (await entityOf(u.id, 'character', 'Aldric')).id,
				item: (await entityOf(u.id, 'item', 'Sword')).id,
				faction: (await entityOf(u.id, 'faction', 'The Watch')).id,
				place: (await entityOf(u.id, 'place', 'The Rat')).id,
				memberOf: (await shipped('member_of')).id,
				statement: (await shipped('statement')).id,
				age: age.id
			};
		}

		for (const { code, constraint, build } of CASES) {
			it(`${code}: the rules say it and the database refuses it as ${constraint}`, async () => {
				const ctx = await fixture();
				const shape = build(ctx);
				const [predicate] = await db
					.select()
					.from(relationType)
					.where(eq(relationType.id, shape.predicateId));
				const kinds = await entityKindIndexForUniverse(db, ctx.universeId);
				const kindOf = async (id: string) => {
					const [row] = await db
						.select({ kindId: entity.kindId })
						.from(entity)
						.where(eq(entity.id, id));
					return (
						Object.entries(SHIPPED_ENTITY_KIND_ID).find(([, v]) => v === row?.kindId)?.[0] ?? ''
					);
				};
				const violations = validateClaim(
					{
						subjectKind: await kindOf(shape.subject),
						objectEntityKind: shape.objectEntity ? await kindOf(shape.objectEntity) : null,
						objectLiteral: shape.objectLiteral ?? null
					},
					predicate!,
					kinds
				);
				expect(violations).toContain(code);

				await expectConstraintViolation(
					db.insert(claim).values({
						universeId: ctx.universeId,
						subjectEntityId: shape.subject,
						predicateId: shape.predicateId,
						objectEntityId: shape.objectEntity ?? null,
						objectLiteral: shape.objectLiteral ?? null,
						sourceKind: 'gm',
						authorKind: 'human'
					}),
					constraint
				);
			});
		}

		it('selfClaim: an entry is not its own object', async () => {
			const ctx = await fixture();
			const protects = await shipped('protects');
			const [predicate] = await db
				.select()
				.from(relationType)
				.where(eq(relationType.id, protects.id));
			const kinds = await entityKindIndexForUniverse(db, ctx.universeId);
			expect(
				validateClaim(
					{
						subjectKind: 'character',
						objectEntityKind: 'character',
						objectLiteral: null,
						selfLoop: true
					},
					predicate!,
					kinds
				)
			).toContain('selfClaim');
			await expectConstraintViolation(
				db.insert(claim).values({
					universeId: ctx.universeId,
					subjectEntityId: ctx.character,
					predicateId: protects.id,
					objectEntityId: ctx.character,
					sourceKind: 'gm',
					authorKind: 'human'
				}),
				'claim_subject_ne_object'
			);
		});

		it('agrees on the claims that are fine, and admits a kind under the one the predicate lists', async () => {
			const ctx = await fixture();
			const tavern = await createEntityKind(db, ctx.universeId, {
				label: 'Tavern',
				parentKey: 'place'
			});
			const inn = await entityOf(ctx.universeId, tavern.id, 'Gilded Rat');
			const locatedIn = await shipped('located_in');
			const city = await entityOf(ctx.universeId, 'place', 'Valdoria');
			// A tavern is a place, so a tavern can be the object of `located in` (range: place).
			const [row] = await db
				.insert(claim)
				.values({
					universeId: ctx.universeId,
					subjectEntityId: ctx.character,
					predicateId: locatedIn.id,
					objectEntityId: inn.id,
					sourceKind: 'gm',
					authorKind: 'human'
				})
				.returning();
			expect(row).toBeDefined();
			const kinds = await entityKindIndexForUniverse(db, ctx.universeId);
			expect(
				validateClaim(
					{ subjectKind: 'character', objectEntityKind: tavern.key, objectLiteral: null },
					locatedIn,
					kinds
				)
			).toEqual([]);
			// A value of the right type, on a predicate that takes one.
			await db.insert(claim).values({
				universeId: ctx.universeId,
				subjectEntityId: ctx.character,
				predicateId: ctx.age,
				objectLiteral: { value: 41 },
				sourceKind: 'gm',
				authorKind: 'human'
			});
			void city;
		});

		it('refuses a predicate or an entry from another universe', async () => {
			const ctx = await fixture();
			const other = await insertHomebrewUniverse(db);
			const stranger = await entityOf(other.id, 'faction', 'Stranger');
			await expectConstraintViolation(
				db.insert(claim).values({
					universeId: ctx.universeId,
					subjectEntityId: ctx.character,
					predicateId: ctx.memberOf,
					objectEntityId: stranger.id,
					sourceKind: 'gm',
					authorKind: 'human'
				}),
				'claim_entities_in_universe'
			);
			const [foreignPredicate] = await db
				.insert(relationType)
				.values({
					universeId: other.id,
					label: unique('foreign'),
					inverseLabel: 'foreign by',
					cardinality: 'many_to_many',
					allowedFrom: ['character'],
					allowedTo: ['faction']
				})
				.returning();
			await expectConstraintViolation(
				db.insert(claim).values({
					universeId: ctx.universeId,
					subjectEntityId: ctx.character,
					predicateId: foreignPredicate!.id,
					objectEntityId: ctx.faction,
					sourceKind: 'gm',
					authorKind: 'human'
				}),
				'claim_predicate_scope'
			);
		});

		it('does not reason over a functional predicate yet: a second value is stored, not refused', async () => {
			const ctx = await fixture();
			const locatedIn = await shipped('located_in');
			expect(locatedIn.functional).toBe(true);
			const a = await entityOf(ctx.universeId, 'place', 'North');
			const b = await entityOf(ctx.universeId, 'place', 'South');
			for (const where of [a, b]) {
				await db.insert(claim).values({
					universeId: ctx.universeId,
					subjectEntityId: ctx.character,
					predicateId: locatedIn.id,
					objectEntityId: where.id,
					sourceKind: 'gm',
					authorKind: 'human'
				});
			}
			const rows = await db
				.select()
				.from(claim)
				.where(and(eq(claim.subjectEntityId, ctx.character), eq(claim.predicateId, locatedIn.id)));
			expect(rows).toHaveLength(2);
		});

		it('freezes what a predicate takes once it has claims', async () => {
			const ctx = await fixture();
			await db.insert(claim).values({
				universeId: ctx.universeId,
				subjectEntityId: ctx.character,
				predicateId: ctx.age,
				objectLiteral: { value: 41 },
				sourceKind: 'gm',
				authorKind: 'human'
			});
			await expectConstraintViolation(
				db
					.update(relationType)
					.set({ objectKind: 'entity', valueType: null, allowedTo: ['place'] })
					.where(eq(relationType.id, ctx.age)),
				'relation_type_object_kind_frozen'
			);
		});
	});

	describe('what a claim leaves behind', () => {
		it('goes with the entry at either end, and takes its revelations with it', async () => {
			const u = await insertHomebrewUniverse(db);
			const session = await entityOf(u.id, 'session', 'Session 1');
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'faction', 'B');
			const memberOf = await shipped('member_of');
			const [row] = await db
				.insert(claim)
				.values({
					universeId: u.id,
					subjectEntityId: a.id,
					predicateId: memberOf.id,
					objectEntityId: b.id,
					sourceKind: 'gm',
					authorKind: 'human'
				})
				.returning();
			await revealClaimLive(db, {
				universeId: u.id,
				claimId: row!.id,
				sessionEntityId: session.id
			});
			expect(
				await db.select().from(revelation).where(eq(revelation.claimId, row!.id))
			).toHaveLength(1);

			await db.delete(entity).where(eq(entity.id, b.id));
			expect(await db.select().from(claim).where(eq(claim.id, row!.id))).toHaveLength(0);
			expect(
				await db.select().from(revelation).where(eq(revelation.universeId, u.id))
			).toHaveLength(0);
		});

		it('is revealed once per session, and a revelation names exactly what its kind says', async () => {
			const u = await insertHomebrewUniverse(db);
			const session = await entityOf(u.id, 'session', 'Session 1');
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'faction', 'B');
			const memberOf = await shipped('member_of');
			const [row] = await db
				.insert(claim)
				.values({
					universeId: u.id,
					subjectEntityId: a.id,
					predicateId: memberOf.id,
					objectEntityId: b.id,
					sourceKind: 'gm',
					authorKind: 'human'
				})
				.returning();
			const first = await revealClaimLive(db, {
				universeId: u.id,
				claimId: row!.id,
				sessionEntityId: session.id
			});
			const again = await revealClaimLive(db, {
				universeId: u.id,
				claimId: row!.id,
				sessionEntityId: session.id
			});
			expect(again.id).toBe(first.id);
			expect(again.confirmedAt?.getTime()).toBe(first.confirmedAt?.getTime());

			await expectConstraintViolation(
				db
					.insert(revelation)
					.values({ universeId: u.id, kind: 'entity', entityId: a.id, claimId: row!.id }),
				'revelation_claim_kind'
			);
			await expectConstraintViolation(
				db
					.insert(revelation)
					.values({ universeId: u.id, kind: 'claim', entityId: a.id, claimId: row!.id }),
				'revelation_entity_kind'
			);
		});
	});

	describe('written by an accepted proposal', () => {
		async function proposeLink(
			universeId: string,
			trigger: 'import' | 'ask',
			typeId: string,
			from: string,
			to: string
		) {
			const { proposals } = await createProposalPlan(db, {
				universeId,
				trigger,
				summary: 'One link.',
				candidateCap: 1,
				estimatedCredits: 0,
				candidates: [
					{
						kind: 'relation',
						targetEntityId: from,
						relationTypeId: typeId,
						relatedEntityId: to,
						rationale: 'the page says so',
						evidence: { documentId: 'doc-1' },
						rank: 0
					}
				]
			});
			return proposals[0]!;
		}

		it('says where it came from, and undoing it takes away that claim and no other', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'faction', 'B');
			const memberOf = await shipped('member_of');
			const edge = {
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId: memberOf.id,
				objectEntityId: b.id
			};
			// The GM said it too, in their own right. The accept below is a second source.
			await db.insert(claim).values({ ...edge, sourceKind: 'gm', authorKind: 'human' });

			const viaImport = await proposeLink(u.id, 'import', memberOf.id, a.id, b.id);
			await acceptProposal(db, { proposalId: viaImport.id });
			let rows = await db.select().from(claim).where(eq(claim.universeId, u.id));
			expect(rows.map((row) => row.sourceKind).sort()).toEqual(['gm', 'import']);
			const written = rows.find((row) => row.sourceKind === 'import')!;
			expect(written).toMatchObject({ authorKind: 'ai_accepted', proposalId: viaImport.id });

			await undoAcceptedProposal(db, {
				universeId: viaImport.universeId,
				proposalId: viaImport.id
			});
			rows = await db.select().from(claim).where(eq(claim.universeId, u.id));
			expect(rows.map((row) => row.sourceKind)).toEqual(['gm']);

			// Accepted from Ask this time: a `proposal` source.
			const viaAsk = await proposeLink(u.id, 'ask', memberOf.id, a.id, b.id);
			await acceptProposal(db, { proposalId: viaAsk.id });
			rows = await db.select().from(claim).where(eq(claim.universeId, u.id));
			expect(rows.map((row) => row.sourceKind).sort()).toEqual(['gm', 'proposal']);
		});

		it('refuses a link whose ends its predicate does not admit before anything is written', async () => {
			const u = await insertHomebrewUniverse(db);
			const item = await entityOf(u.id, 'item', 'Sword');
			const b = await entityOf(u.id, 'faction', 'B');
			const memberOf = await shipped('member_of');
			const link = await proposeLink(u.id, 'import', memberOf.id, item.id, b.id);
			await expect(acceptProposal(db, { proposalId: link.id })).rejects.toThrow();
			expect(await db.select().from(claim).where(eq(claim.universeId, u.id))).toEqual([]);
		});
	});

	describe('merging a predicate moves its claims', () => {
		async function ownType(universeId: string, label: string, from: string[], to: string[]) {
			const [row] = await db
				.insert(relationType)
				.values({
					universeId,
					label,
					inverseLabel: `${label} by`,
					cardinality: 'many_to_many',
					allowedFrom: from,
					allowedTo: to
				})
				.returning();
			return row!;
		}

		it('moves what the surviving predicate admits, and says so when it does not', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'character', 'B');
			const place = await entityOf(u.id, 'place', 'P');
			const wide = await ownType(u.id, unique('wide'), ['character'], ['character', 'place']);
			const narrow = await ownType(u.id, unique('narrow'), ['character'], ['character']);
			const loser = await ownType(u.id, unique('loser'), ['character'], ['character', 'place']);
			const claimBetween = (to: string) =>
				db.insert(claim).values({
					universeId: u.id,
					subjectEntityId: a.id,
					predicateId: loser.id,
					objectEntityId: to,
					sourceKind: 'gm',
					authorKind: 'human'
				});
			await claimBetween(b.id);
			await claimBetween(place.id);

			// `narrow` has no place in its range, so the claim to a place cannot move.
			await expect(
				mergeRelationTypes(db, u.id, { fromTypeId: loser.id, intoTypeId: narrow.id })
			).rejects.toBeInstanceOf(RelationTypeMergeNotAdmittedError);
			expect(
				await db
					.select()
					.from(claim)
					.where(and(eq(claim.universeId, u.id), eq(claim.predicateId, loser.id)))
			).toHaveLength(2);

			const result = await mergeRelationTypes(db, u.id, {
				fromTypeId: loser.id,
				intoTypeId: wide.id
			});
			expect(result).toMatchObject({ movedCount: 2, dedupedCount: 0 });
			expect(
				await db
					.select()
					.from(claim)
					.where(and(eq(claim.universeId, u.id), eq(claim.predicateId, wide.id)))
			).toHaveLength(2);
		});

		it('leaves a retracted claim out of the count and moves it anyway', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'character', 'B');
			const survivor = await ownType(u.id, unique('survivor'), ['character'], ['character']);
			const loser = await ownType(u.id, unique('loser'), ['character'], ['character']);
			const edge = (status: 'active' | 'retracted') => ({
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId: loser.id,
				objectEntityId: b.id,
				sourceKind: 'gm' as const,
				authorKind: 'human' as const,
				status
			});
			await db.insert(claim).values(edge('active'));
			await db.insert(claim).values(edge('retracted'));
			const result = await mergeRelationTypes(db, u.id, {
				fromTypeId: loser.id,
				intoTypeId: survivor.id
			});
			expect(result.movedCount).toBe(1);
			const moved = await db
				.select({ status: claim.status })
				.from(claim)
				.where(and(eq(claim.universeId, u.id), inArray(claim.predicateId, [survivor.id])));
			expect(moved.map((row) => row.status).sort()).toEqual(['active', 'retracted']);
		});

		it('keeps a GM claim on the losing type next to an AI claim on the surviving one, and drops only a same-source collision', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'character', 'B');
			const c = await entityOf(u.id, 'character', 'C');
			const survivor = await ownType(u.id, unique('survivor'), ['character'], ['character']);
			const loser = await ownType(u.id, unique('loser'), ['character'], ['character']);
			const edge = (predicateId: string, to: string, source: 'gm' | 'import') => ({
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId,
				objectEntityId: to,
				sourceKind: source,
				authorKind: source === 'gm' ? ('human' as const) : ('ai_accepted' as const)
			});
			// A -> B: the GM said it on the losing type, an import on the surviving one.
			await db.insert(claim).values(edge(loser.id, b.id, 'gm'));
			await db.insert(claim).values(edge(survivor.id, b.id, 'import'));
			// A -> C: the same source says it on both, which is one claim after the merge.
			await db.insert(claim).values(edge(loser.id, c.id, 'gm'));
			await db.insert(claim).values(edge(survivor.id, c.id, 'gm'));

			const result = await mergeRelationTypes(db, u.id, {
				fromTypeId: loser.id,
				intoTypeId: survivor.id
			});
			expect(result).toMatchObject({ movedCount: 1, dedupedCount: 1 });
			const rows = await db
				.select({ to: claim.objectEntityId, source: claim.sourceKind, author: claim.authorKind })
				.from(claim)
				.where(and(eq(claim.universeId, u.id), eq(claim.predicateId, survivor.id)));
			expect(
				rows
					.filter((r) => r.to === b.id)
					.map((r) => r.source)
					.sort()
			).toEqual(['gm', 'import']);
			expect(rows.filter((r) => r.to === c.id)).toHaveLength(1);
		});

		it('treats the same edge over another interval as another claim, and drops only an identical interval', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const b = await entityOf(u.id, 'character', 'B');
			const c = await entityOf(u.id, 'character', 'C');
			const survivor = await ownType(u.id, unique('survivor'), ['character'], ['character']);
			const loser = await ownType(u.id, unique('loser'), ['character'], ['character']);
			const edge = (
				predicateId: string,
				to: string,
				validFrom: number | null,
				validTo: number | null
			) => ({
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId,
				objectEntityId: to,
				sourceKind: 'gm' as const,
				authorKind: 'human' as const,
				validFrom,
				validTo
			});
			// A -> B: the surviving type says it over session 1, the losing one over session 3.
			await db.insert(claim).values(edge(survivor.id, b.id, 1, 1));
			await db.insert(claim).values(edge(loser.id, b.id, 3, 3));
			// A -> C: both say it over session 1 only, which is one claim after the merge. An
			// open-ended claim and one over 1..1 are not the same interval either.
			await db.insert(claim).values(edge(survivor.id, c.id, 1, 1));
			await db.insert(claim).values(edge(loser.id, c.id, 1, 1));
			await db.insert(claim).values(edge(loser.id, c.id, null, null));

			const result = await mergeRelationTypes(db, u.id, {
				fromTypeId: loser.id,
				intoTypeId: survivor.id
			});
			expect(result).toMatchObject({ movedCount: 2, dedupedCount: 1 });
			const rows = await db
				.select({ to: claim.objectEntityId, from: claim.validFrom, until: claim.validTo })
				.from(claim)
				.where(and(eq(claim.universeId, u.id), eq(claim.predicateId, survivor.id)));
			const intervals = (to: string) =>
				rows
					.filter((r) => r.to === to)
					.map((r) => `${r.from ?? ''}..${r.until ?? ''}`)
					.sort();
			expect(intervals(b.id)).toEqual(['1..1', '3..3']);
			expect(intervals(c.id)).toEqual(['..', '1..1']);
		});

		it('refuses cleanly when a claim that is no longer active would not fit the surviving type', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const place = await entityOf(u.id, 'place', 'P');
			const narrow = await ownType(u.id, unique('narrow'), ['character'], ['character']);
			const loser = await ownType(u.id, unique('loser'), ['character'], ['character', 'place']);
			await db.insert(claim).values({
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId: loser.id,
				objectEntityId: place.id,
				sourceKind: 'gm',
				authorKind: 'human',
				status: 'retracted'
			});
			await expect(
				mergeRelationTypes(db, u.id, { fromTypeId: loser.id, intoTypeId: narrow.id })
			).rejects.toBeInstanceOf(RelationTypeMergeNotAdmittedError);
			// Nothing moved and the losing type is still there.
			expect(
				await db
					.select()
					.from(claim)
					.where(and(eq(claim.universeId, u.id), eq(claim.predicateId, loser.id)))
			).toHaveLength(1);
		});

		it('will not merge a value predicate that has claims onto an entry predicate', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await entityOf(u.id, 'character', 'A');
			const entityType = await ownType(u.id, unique('plain'), ['character'], ['character']);
			const [literal] = await db
				.insert(relationType)
				.values({
					universeId: u.id,
					label: unique('title'),
					inverseLabel: 'title',
					cardinality: 'many_to_one',
					allowedFrom: ['character'],
					allowedTo: [],
					objectKind: 'literal',
					valueType: 'text'
				})
				.returning();
			await db.insert(claim).values({
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId: literal!.id,
				objectLiteral: { value: 'Queen' },
				sourceKind: 'gm',
				authorKind: 'human'
			});
			await expect(
				mergeRelationTypes(db, u.id, { fromTypeId: literal!.id, intoTypeId: entityType.id })
			).rejects.toBeInstanceOf(RelationTypeNotMergeableError);
		});
	});
});
