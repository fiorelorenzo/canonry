/**
 * LOR-1236: derived claims. The rule library is `@canonry/canon` (tested there without a
 * database); this is the writer around it and what the database holds about its rows: that each
 * derived claim keeps the premises it stands on and shows its chain, that it holds only where all
 * of them hold, that it goes when a premise goes, whoever wrote the change, that every writer of
 * claims leaves the graph derived, and that none of it reaches the players or the GM's counts.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	closeDb,
	createEntityKind,
	createProposalPlan,
	derivationChains,
	entityBrowserPage,
	mergeRelationTypes,
	publicEntityBySlug,
	recentActivity,
	refreshDerivedClaims,
	relationsFor,
	revealClaimLive,
	setClaimInterval,
	ClaimDerivedError,
	undoAcceptedProposal,
	type Db
} from '../src/index.js';
import { publishWorld } from '../src/publish-world.js';
import { claim, claimPremise } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { revelation } from '../src/schema/players.js';
import { relationType } from '../src/schema/relation.js';
import { universe } from '../src/schema/universe.js';
import { expectConstraintViolation, insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { addressOf } from './player-address.js';

describe('derived claims (LOR-1236)', () => {
	let db: Db;
	let partOf: typeof relationType.$inferSelect;
	let allyOf: typeof relationType.$inferSelect;

	beforeAll(async () => {
		db = testDb();
		const shipped = async (key: string) => {
			const [row] = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.key, key), eq(relationType.objectKind, 'entity')));
			const own = row && row.universeId === null ? row : undefined;
			if (!own) throw new Error(`no shipped "${key}" predicate`);
			return own;
		};
		partOf = await shipped('part_of');
		allyOf = await shipped('ally_of');
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function newEntity(universeId: string, kindId: string, name: string) {
		const [row] = await db
			.insert(entity)
			.values({ universeId, kindId, name, slug: unique(name.toLowerCase()) })
			.returning();
		return row!;
	}
	const place = (universeId: string, name: string) =>
		newEntity(universeId, SHIPPED_ENTITY_KIND_ID.place, name);
	const character = (universeId: string, name: string) =>
		newEntity(universeId, SHIPPED_ENTITY_KIND_ID.character, name);
	const session = (universeId: string, name: string) =>
		newEntity(universeId, SHIPPED_ENTITY_KIND_ID.session, name);

	/** A claim somebody wrote, refreshed as a writer would. */
	async function state(
		universeId: string,
		subject: string,
		predicateId: string,
		object: string,
		interval: { validFrom?: number | null; validTo?: number | null } = {}
	) {
		const [row] = await db
			.insert(claim)
			.values({
				universeId,
				subjectEntityId: subject,
				predicateId,
				objectEntityId: object,
				sourceKind: 'gm',
				authorKind: 'human',
				validFrom: interval.validFrom ?? null,
				validTo: interval.validTo ?? null
			})
			.returning();
		await refreshDerivedClaims(db, universeId, { entityIds: [subject, object] });
		return row!;
	}

	const derivedIn = (universeId: string) =>
		db
			.select()
			.from(claim)
			.where(and(eq(claim.universeId, universeId), eq(claim.sourceKind, 'derived')));

	/** What a universe's derived claims say, by name, for readable assertions. */
	async function derivedSaying(universeId: string) {
		const rows = await derivedIn(universeId);
		const names = new Map(
			(await db.select().from(entity).where(eq(entity.universeId, universeId))).map((e) => [
				e.id,
				e.name
			])
		);
		const predicates = new Map(
			(await db.select().from(relationType)).map((p) => [p.id, p.key + '/' + p.label])
		);
		return rows
			.map(
				(row) =>
					`${names.get(row.subjectEntityId)} ${predicates.get(row.predicateId)?.split('/')[0]} ${names.get(row.objectEntityId!)} [${row.validFrom ?? ''}..${row.validTo ?? ''}]`
			)
			.sort();
	}

	/** An inverse pair of the universe's own: "guards" from characters to places and "guarded by"
	 * back, written the way a pair is, in one transaction. */
	async function guardPair(universeId: string) {
		return db.transaction(async (tx) => {
			const tag = unique('g');
			const [guards] = await tx
				.insert(relationType)
				.values({
					universeId,
					label: `guards ${tag}`,
					inverseLabel: `guarded by ${tag}`,
					cardinality: 'one_to_many',
					allowedFrom: ['character'],
					allowedTo: ['place']
				})
				.returning();
			const [guardedBy] = await tx
				.insert(relationType)
				.values({
					universeId,
					label: `guarded by ${tag}`,
					inverseLabel: `guards ${tag}`,
					cardinality: 'many_to_one',
					allowedFrom: ['place'],
					allowedTo: ['character'],
					inverseOf: guards!.id
				})
				.returning();
			await tx
				.update(relationType)
				.set({ inverseOf: guardedBy!.id })
				.where(eq(relationType.id, guards!.id));
			return { guards: guards!, guardedBy: guardedBy! };
		});
	}

	describe('the rules, written to the database', () => {
		it('derives the inverse of a pair with the claim it stands on, and shows its chain', async () => {
			const u = await insertHomebrewUniverse(db);
			const { guards, guardedBy } = await guardPair(u.id);
			const aldric = await character(u.id, 'Aldric');
			const gate = await place(u.id, 'The Gate');
			const stated = await state(u.id, aldric.id, guards.id, gate.id);

			const [derived] = await derivedIn(u.id);
			expect(derived).toMatchObject({
				subjectEntityId: gate.id,
				predicateId: guardedBy.id,
				objectEntityId: aldric.id,
				sourceKind: 'derived',
				authorKind: 'human',
				status: 'active',
				rule: 'inverse',
				proposalId: null,
				sourceRevisionId: null
			});
			const premises = await db
				.select()
				.from(claimPremise)
				.where(eq(claimPremise.claimId, derived!.id));
			expect(premises).toEqual([{ claimId: derived!.id, premiseId: stated.id, position: 0 }]);

			const chains = await derivationChains(db, [derived!.id]);
			const chain = chains.get(derived!.id)!;
			expect(chain.map((step) => [step.claimId, step.rule])).toEqual([
				[stated.id, null],
				[derived!.id, 'inverse']
			]);
			expect(chain[0]?.subject.name).toBe('Aldric');
			expect(chain[1]?.premiseIds).toEqual([stated.id]);
		});

		it('derives the other direction of a symmetric predicate', async () => {
			const u = await insertHomebrewUniverse(db);
			const x = await character(u.id, 'Xan');
			const y = await character(u.id, 'Yara');
			await state(u.id, x.id, allyOf.id, y.id);
			expect(await derivedSaying(u.id)).toEqual(['Yara ally_of Xan [..]']);
			const [derived] = await derivedIn(u.id);
			expect(derived?.rule).toBe('symmetric');
		});

		it('closes a transitive predicate over a cycle without deriving a claim on an entry itself', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			await state(u.id, a.id, partOf.id, b.id);
			await state(u.id, b.id, partOf.id, c.id);
			await state(u.id, c.id, partOf.id, a.id);
			expect(await derivedSaying(u.id)).toEqual([
				'A part_of C [..]',
				'B part_of A [..]',
				'C part_of B [..]'
			]);
			const derived = await derivedIn(u.id);
			expect(derived.every((row) => row.subjectEntityId !== row.objectEntityId)).toBe(true);
		});

		it('goes with its universe: a cascade that deletes premises and derived claims together', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b, c, d] = [
				await place(u.id, 'A'),
				await place(u.id, 'B'),
				await place(u.id, 'C'),
				await place(u.id, 'D')
			];
			await state(u.id, a.id, partOf.id, b.id);
			await state(u.id, b.id, partOf.id, c.id);
			await state(u.id, c.id, partOf.id, d.id);
			expect(await derivedIn(u.id)).toHaveLength(3);
			await db.delete(universe).where(eq(universe.id, u.id));
			expect(await db.select().from(claim).where(eq(claim.universeId, u.id))).toEqual([]);
		});

		it("admits a derived claim's ends through the kind hierarchy", async () => {
			const u = await insertHomebrewUniverse(db);
			// a tavern is a place, so a tavern part of a district part of a city is part of the city
			const tavern = await createEntityKind(db, u.id, { parentKey: 'place', label: 'Tavern' });
			const inn = await newEntity(u.id, tavern.id, 'The Inn');
			const district = await place(u.id, 'The Quarter');
			const city = await place(u.id, 'The City');
			await state(u.id, inn.id, partOf.id, district.id);
			await state(u.id, district.id, partOf.id, city.id);
			expect(await derivedSaying(u.id)).toEqual(['The Inn part_of The City [..]']);
		});

		it('is a fixed point: deriving again changes nothing, and a stated claim is not derived over', async () => {
			const u = await insertHomebrewUniverse(db);
			const x = await character(u.id, 'Xan');
			const y = await character(u.id, 'Yara');
			await state(u.id, x.id, allyOf.id, y.id);
			await state(u.id, y.id, allyOf.id, x.id);
			expect(await derivedIn(u.id)).toEqual([]);
		});
	});

	describe('time', () => {
		async function world() {
			const u = await insertHomebrewUniverse(db);
			for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) await session(u.id, `Session ${n}`);
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			return { u, a, b, c };
		}

		it('holds only where every premise does: the intersection of their intervals', async () => {
			const { u, a, b, c } = await world();
			await state(u.id, a.id, partOf.id, b.id, { validFrom: 1, validTo: 6 });
			await state(u.id, b.id, partOf.id, c.id, { validFrom: 4 });
			expect(await derivedSaying(u.id)).toEqual(['A part_of C [4..6]']);
		});

		it('derives nothing for premises that never hold together', async () => {
			const { u, a, b, c } = await world();
			await state(u.id, a.id, partOf.id, b.id, { validFrom: 1, validTo: 3 });
			await state(u.id, b.id, partOf.id, c.id, { validFrom: 4, validTo: 8 });
			expect(await derivedIn(u.id)).toEqual([]);
		});

		it('follows a premise whose interval the GM edits, through the writer', async () => {
			const { u, a, b, c } = await world();
			const ab = await state(u.id, a.id, partOf.id, b.id, { validFrom: 1, validTo: 6 });
			await state(u.id, b.id, partOf.id, c.id, { validFrom: 4 });
			const interval = (validFrom: number | null, validTo: number | null) => ({
				universeId: u.id,
				claimIds: [ab.id],
				interval: { validFrom, validTo, validLabel: null }
			});

			await setClaimInterval(db, interval(1, 3));
			expect(await derivedIn(u.id)).toEqual([]);
			await setClaimInterval(db, interval(5, 8));
			expect(await derivedSaying(u.id)).toEqual(['A part_of C [5..8]']);
			await setClaimInterval(db, interval(null, null));
			expect(await derivedSaying(u.id)).toEqual(['A part_of C [4..]']);
		});

		it('has no interval of its own to edit', async () => {
			const { u, a, b, c } = await world();
			await state(u.id, a.id, partOf.id, b.id);
			await state(u.id, b.id, partOf.id, c.id);
			const [derived] = await derivedIn(u.id);
			await expect(
				setClaimInterval(db, {
					universeId: u.id,
					claimIds: [derived!.id],
					interval: { validFrom: 1, validTo: 2, validLabel: null }
				})
			).rejects.toBeInstanceOf(ClaimDerivedError);
		});
	});

	describe('retraction', () => {
		async function chain() {
			const u = await insertHomebrewUniverse(db);
			const [a, b, c, d] = [
				await place(u.id, 'A'),
				await place(u.id, 'B'),
				await place(u.id, 'C'),
				await place(u.id, 'D')
			];
			const ab = await state(u.id, a.id, partOf.id, b.id);
			const bc = await state(u.id, b.id, partOf.id, c.id);
			const cd = await state(u.id, c.id, partOf.id, d.id);
			return { u, a, b, c, d, ab, bc, cd };
		}

		it('drops every claim derived from a claim that is deleted, by the database alone', async () => {
			const { u, bc } = await chain();
			expect(await derivedSaying(u.id)).toHaveLength(3);
			// no refresh: this is a writer that knows nothing of rules
			await db.delete(claim).where(eq(claim.id, bc.id));
			expect(await derivedIn(u.id)).toEqual([]);
		});

		it('drops them when the premise is retracted or superseded, and when it says something else', async () => {
			for (const change of [
				{ status: 'retracted' as const },
				{ status: 'superseded' as const },
				{ validFrom: 3, validTo: 4 }
			]) {
				const { u, bc } = await chain();
				await db.update(claim).set(change).where(eq(claim.id, bc.id));
				expect(await derivedIn(u.id), JSON.stringify(change)).toEqual([]);
			}
		});

		it('leaves a derived claim alone when only the premise is touched without changing what it says', async () => {
			const { u, bc } = await chain();
			await db.update(claim).set({ updatedAt: new Date() }).where(eq(claim.id, bc.id));
			expect(await derivedIn(u.id)).toHaveLength(3);
		});

		it('derives again, over a premise that is left, what another path still carries', async () => {
			const { u, a, b, c } = await chain();
			// a second way from A to C, through B2
			const b2 = await place(u.id, 'B2');
			await state(u.id, a.id, partOf.id, b2.id);
			await state(u.id, b2.id, partOf.id, c.id);
			const between = async () =>
				(await derivedIn(u.id)).find(
					(row) => row.subjectEntityId === a.id && row.objectEntityId === c.id
				)!;
			const before = await between();
			// whichever way the chain was read, take away the first claim it stands on
			const [first] = await db
				.select()
				.from(claimPremise)
				.where(and(eq(claimPremise.claimId, before.id), eq(claimPremise.position, 0)));
			await db.delete(claim).where(eq(claim.id, first!.premiseId));
			expect(await derivedIn(u.id)).not.toContainEqual(expect.objectContaining({ id: before.id }));

			await refreshDerivedClaims(db, u.id, { entityIds: [a.id, b.id, b2.id] });
			const after = await between();
			expect(after.id).not.toBe(before.id);
			const premises = await db
				.select()
				.from(claimPremise)
				.where(eq(claimPremise.claimId, after.id));
			expect(premises.map((row) => row.premiseId)).not.toContain(first!.premiseId);
			// and the claim that stood on the derived one is carried by the same other path
			expect(await derivedSaying(u.id)).toContain('A part_of D [..]');
		});

		it('keeps the identity of a claim whose chain changes but whose meaning does not', async () => {
			const { u, a, c, d, cd } = await chain();
			const [ad] = (await derivedIn(u.id)).filter(
				(row) => row.subjectEntityId === a.id && row.objectEntityId === d.id
			);
			// A becomes part of C by a claim somebody writes: the derived A-C goes (the stated one says
			// it), and A-D, which stood on it, stands on the stated claim instead and stays itself.
			const ac = await state(u.id, a.id, partOf.id, c.id);
			const after = (await derivedIn(u.id)).filter(
				(row) => row.subjectEntityId === a.id && row.objectEntityId === d.id
			);
			expect(after.map((row) => row.id)).toEqual([ad!.id]);
			const premises = await db
				.select()
				.from(claimPremise)
				.where(eq(claimPremise.claimId, ad!.id))
				.orderBy(claimPremise.position);
			expect(premises.map((row) => row.premiseId)).toEqual([ac.id, cd.id]);
			expect(await derivedSaying(u.id)).toEqual(['A part_of D [..]', 'B part_of D [..]']);
		});

		it('is incremental and exact: scoped refreshes after every write equal one over the whole universe', async () => {
			const u = await insertHomebrewUniverse(db);
			const places = await Promise.all(
				['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].map((n) => place(u.id, n))
			);
			const people = await Promise.all(['X1', 'X2', 'X3'].map((n) => character(u.id, n)));
			const [p1, p2, p3, p4, p5, p6] = places;
			const [x1, x2, x3] = people;
			await state(u.id, p1!.id, partOf.id, p2!.id);
			await state(u.id, p3!.id, partOf.id, p4!.id);
			await state(u.id, p2!.id, partOf.id, p3!.id);
			await state(u.id, p5!.id, partOf.id, p6!.id);
			await state(u.id, x1!.id, allyOf.id, x2!.id);
			await state(u.id, x2!.id, allyOf.id, x3!.id);
			await state(u.id, p4!.id, partOf.id, p5!.id);
			const scoped = await derivedSaying(u.id);
			expect(scoped.length).toBeGreaterThan(8);

			const again = await refreshDerivedClaims(db, u.id);
			expect(again).toMatchObject({ inserted: 0, removed: 0, rechained: 0 });
			expect(await derivedSaying(u.id)).toEqual(scoped);
		});
	});

	describe('every writer of claims leaves the graph derived', () => {
		it('derives on accept and withdraws on undo', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			await state(u.id, a.id, partOf.id, b.id);
			const { proposals } = await createProposalPlan(db, {
				universeId: u.id,
				trigger: 'tool',
				origin: 'mcp:Claude',
				summary: 'one claim',
				candidateCap: 1,
				estimatedCredits: 0,
				status: 'spent',
				candidates: [
					{
						kind: 'relation',
						targetEntityId: b.id,
						relationTypeId: partOf.id,
						relatedEntityId: c.id,
						rationale: 'because',
						evidence: [],
						patch: {},
						rank: 0
					}
				]
			});
			expect(await derivedIn(u.id)).toEqual([]);
			await acceptProposal(db, { proposalId: proposals[0]!.id });
			expect(await derivedSaying(u.id)).toEqual(['A part_of C [..]']);
			const [derived] = await derivedIn(u.id);
			expect(derived).toMatchObject({ sourceKind: 'derived', authorKind: 'human' });

			await undoAcceptedProposal(db, {
				universeId: proposals[0]!.universeId,
				proposalId: proposals[0]!.id
			});
			expect(await derivedIn(u.id)).toEqual([]);
		});

		it('drops what stood on the claims of an entry that is deleted', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			await state(u.id, a.id, partOf.id, b.id);
			await state(u.id, b.id, partOf.id, c.id);
			expect(await derivedSaying(u.id)).toEqual(['A part_of C [..]']);
			// the entry in the middle goes: its claims cascade, and what stood on them with them
			await db.delete(entity).where(eq(entity.id, b.id));
			expect(await derivedIn(u.id)).toEqual([]);
		});

		it('is consistent after a predicate merge: derived again on the surviving predicate', async () => {
			const u = await insertHomebrewUniverse(db);
			const own = async (label: string) => {
				const [row] = await db
					.insert(relationType)
					.values({
						universeId: u.id,
						label,
						inverseLabel: `${label} (inverse)`,
						cardinality: 'many_to_many',
						allowedFrom: ['place'],
						allowedTo: ['place'],
						transitive: true
					})
					.returning();
				return row!;
			};
			const inside = await own(unique('inside'));
			const within = await own(unique('within'));
			const [a, b, c, d] = [
				await place(u.id, 'A'),
				await place(u.id, 'B'),
				await place(u.id, 'C'),
				await place(u.id, 'D')
			];
			await state(u.id, a.id, inside.id, b.id);
			await state(u.id, b.id, inside.id, c.id);
			await state(u.id, c.id, within.id, d.id);
			expect(await derivedSaying(u.id)).toHaveLength(1);

			await mergeRelationTypes(db, u.id, { fromTypeId: inside.id, intoTypeId: within.id });

			expect(await derivedSaying(u.id)).toEqual([
				`A ${within.key} C [..]`,
				`A ${within.key} D [..]`,
				`B ${within.key} D [..]`
			]);
			const derived = await derivedIn(u.id);
			expect(derived.every((row) => row.predicateId === within.id)).toBe(true);
			expect(await refreshDerivedClaims(db, u.id)).toMatchObject({ inserted: 0, removed: 0 });
		});
	});

	describe('what a derived claim is not', () => {
		it('is never AI-authored and has no sentence or proposal', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b] = [await place(u.id, 'A'), await place(u.id, 'B')];
			const base = {
				universeId: u.id,
				subjectEntityId: a.id,
				predicateId: partOf.id,
				objectEntityId: b.id,
				sourceKind: 'derived' as const,
				rule: 'transitive' as const
			};
			await expectConstraintViolation(
				db.insert(claim).values({ ...base, authorKind: 'ai_accepted' }),
				'claim_derived_shape'
			);
			await expectConstraintViolation(
				db.insert(claim).values({ ...base, authorKind: 'human', rule: null }),
				'claim_derived_has_rule'
			);
			await expectConstraintViolation(
				db.insert(claim).values({ ...base, authorKind: 'human', rule: 'guess' as 'inverse' }),
				'claim_rule_known'
			);
		});

		it('cannot stand on nothing: a derived claim without premises is refused at commit', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b] = [await place(u.id, 'A'), await place(u.id, 'B')];
			await expectConstraintViolation(
				db.insert(claim).values({
					universeId: u.id,
					subjectEntityId: a.id,
					predicateId: partOf.id,
					objectEntityId: b.id,
					sourceKind: 'derived',
					authorKind: 'human',
					rule: 'transitive'
				}),
				'claim_derived_has_premises'
			);
		});

		it('is deleted, not kept, when it is no longer active', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			await state(u.id, a.id, partOf.id, b.id);
			await state(u.id, b.id, partOf.id, c.id);
			// This universe's alone: the database is shared with every other file of the run.
			await db
				.update(claim)
				.set({ status: 'retracted' })
				.where(and(eq(claim.universeId, u.id), eq(claim.sourceKind, 'derived')));
			expect(
				await db
					.select()
					.from(claim)
					.where(and(eq(claim.universeId, u.id), eq(claim.sourceKind, 'derived')))
			).toEqual([]);
		});
	});

	describe('what the GM reads', () => {
		it('marks a derived relationship in the relations panel with its chain, apart from stated ones', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			const ab = await state(u.id, a.id, partOf.id, b.id);
			const bc = await state(u.id, b.id, partOf.id, c.id);

			const rows = await relationsFor(db, a.id);
			expect(rows.map((r) => [r.other.name, r.direction, r.derived])).toEqual([
				['B', 'from', false],
				['C', 'from', true]
			]);
			const derivedRow = rows.find((r) => r.derived)!;
			expect(derivedRow.chain?.map((step) => step.claimId)).toEqual([
				ab.id,
				bc.id,
				derivedRow.claimIds[0]
			]);
			expect(rows.find((r) => !r.derived)?.chain).toBeNull();
		});

		it('is not counted as something the GM said: browser counts and the activity feed', async () => {
			const u = await insertHomebrewUniverse(db);
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			await state(u.id, a.id, partOf.id, b.id);
			await state(u.id, b.id, partOf.id, c.id);
			expect(await derivedSaying(u.id)).toHaveLength(1);

			const page = await entityBrowserPage(db, u.id, { limit: 10 });
			const counts = Object.fromEntries(page.rows.map((row) => [row.name, row.relationCount]));
			expect(counts).toEqual({ A: 1, B: 2, C: 1 });

			const feed = await recentActivity(db, u.id, { limit: 10 });
			expect(feed.filter((item) => item.kind === 'relation')).toHaveLength(2);
		});
	});

	describe('guardrail 6: nothing reaches the players on its own', () => {
		it('is refused as a revelation by the database', async () => {
			const u = await insertHomebrewUniverse(db);
			const s = await session(u.id, 'Session 1');
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			await state(u.id, a.id, partOf.id, b.id);
			await state(u.id, b.id, partOf.id, c.id);
			const [derived] = await derivedIn(u.id);
			await expectConstraintViolation(
				revealClaimLive(db, {
					universeId: u.id,
					claimId: derived!.id,
					sessionEntityId: s.id
				}),
				'revelation_claim_not_derived'
			);
		});

		it('is never revealed by a publication plan, and a player sees only what the stated claims say', async () => {
			const u = await insertHomebrewUniverse(db);
			const s = await session(u.id, 'Session 1');
			const [a, b, c] = [await place(u.id, 'A'), await place(u.id, 'B'), await place(u.id, 'C')];
			const ab = await state(u.id, a.id, partOf.id, b.id);
			const bc = await state(u.id, b.id, partOf.id, c.id);
			expect(await derivedSaying(u.id)).toHaveLength(1);

			await publishWorld(
				db,
				{
					universeSlug: u.slug,
					sessions: [{ session: s.slug, entities: [a.slug, b.slug, c.slug] }]
				},
				{}
			);

			const revealed = await db
				.select({ claimId: revelation.claimId })
				.from(revelation)
				.where(and(eq(revelation.universeId, u.id), eq(revelation.kind, 'claim')));
			expect(revealed.map((row) => row.claimId).sort()).toEqual([ab.id, bc.id].sort());
			const derivedIds = (await derivedIn(u.id)).map((row) => row.id);
			expect(
				await db.select().from(revelation).where(inArray(revelation.claimId, derivedIds))
			).toEqual([]);

			const page = await publicEntityBySlug(db, u.id, addressOf(a));
			expect(page?.relations.map((r) => r.other.name)).toEqual(['B']);
		});
	});
});
