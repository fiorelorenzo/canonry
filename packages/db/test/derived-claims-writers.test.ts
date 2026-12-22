/**
 * LOR-1236, review: two writers that the first tests did not drive. A predicate paired with an
 * existing one after claims exist derives the inverse of those claims; and two writers of claims
 * in one universe, one deleting a premise and one deriving over it, do not deadlock, because both
 * take the derivation lock before their first write (`lockDerivation`).
 */
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	acceptRelationTypeProposal,
	closeDb,
	createProposalPlan,
	lockDerivation,
	proposeGmRelationType,
	refreshDerivedClaims,
	undoAcceptedProposal,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { relationType } from '../src/schema/relation.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('writers of derived claims (LOR-1236)', () => {
	let db: Db;
	let partOf: string;

	beforeAll(async () => {
		db = testDb();
		const [row] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.key, 'part_of'), isNull(relationType.universeId)));
		partOf = row!.id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	const make = async (
		universeId: string,
		kind: keyof typeof SHIPPED_ENTITY_KIND_ID,
		name: string
	) =>
		(
			await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique(name.toLowerCase())
				})
				.returning()
		)[0]!;

	const derivedIn = (universeId: string) =>
		db
			.select()
			.from(claim)
			.where(and(eq(claim.universeId, universeId), eq(claim.sourceKind, 'derived')));

	it('derives the inverse of claims that were there when a predicate is paired with their predicate', async () => {
		const owner = await insertHomebrewUniverse(db);
		const aldric = await make(owner.id, 'character', 'Aldric');
		const gate = await make(owner.id, 'place', 'The Gate');
		const [guards] = await db
			.insert(relationType)
			.values({
				universeId: owner.id,
				label: unique('guards'),
				inverseLabel: 'is guarded by',
				cardinality: 'one_to_many',
				allowedFrom: ['character'],
				allowedTo: ['place']
			})
			.returning();
		await db.insert(claim).values({
			universeId: owner.id,
			subjectEntityId: aldric.id,
			predicateId: guards!.id,
			objectEntityId: gate.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		expect(await derivedIn(owner.id)).toEqual([]);

		const request = {
			universeId: owner.id,
			userId: owner.ownerUserId,
			locale: 'en',
			label: unique('guarded by'),
			inverseLabel: 'guards',
			cardinality: 'many_to_one' as const,
			objectKind: 'entity' as const,
			valueType: null,
			allowedFrom: ['place'],
			allowedTo: ['character'],
			symmetric: false,
			transitive: false,
			functional: false,
			temporal: false,
			inverseOfTypeId: guards!.id,
			why: 'The gate has a guard.'
		};
		const { proposalId } = await proposeGmRelationType(db, request);
		const accepted = await acceptRelationTypeProposal(db, {
			proposalId,
			decidedBy: owner.ownerUserId
		});

		const derived = await derivedIn(owner.id);
		expect(derived).toHaveLength(1);
		expect(derived[0]).toMatchObject({
			subjectEntityId: gate.id,
			objectEntityId: aldric.id,
			predicateId: accepted.relationTypeId,
			rule: 'inverse'
		});
		expect(await refreshDerivedClaims(db, owner.id)).toMatchObject({ inserted: 0, removed: 0 });
	});

	it('does not deadlock an undo that deletes a premise against an accept that derives over it', async () => {
		const owner = await insertHomebrewUniverse(db);
		const [a, b, z] = [
			await make(owner.id, 'place', 'A'),
			await make(owner.id, 'place', 'B'),
			await make(owner.id, 'place', 'Z')
		];
		const { proposals } = await createProposalPlan(db, {
			universeId: owner.id,
			trigger: 'tool',
			origin: 'mcp:Claude',
			summary: 'one claim',
			candidateCap: 1,
			estimatedCredits: 0,
			status: 'spent',
			candidates: [
				{
					kind: 'relation',
					targetEntityId: a.id,
					relationTypeId: partOf,
					relatedEntityId: b.id,
					rationale: 'because',
					evidence: [],
					patch: {},
					rank: 0
				}
			]
		});
		await acceptProposal(db, { proposalId: proposals[0]!.id });

		// The first writer holds the lock and has not written yet; the undo starts meanwhile. A writer
		// that took the lock only inside its refresh would delete the premise first and then wait for
		// it, while the first writer's derivation waits for that delete: a deadlock.
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		const deriving = db.transaction(async (tx) => {
			await lockDerivation(tx, owner.id);
			await gate;
			await tx.insert(claim).values({
				universeId: owner.id,
				subjectEntityId: z.id,
				predicateId: partOf,
				objectEntityId: a.id,
				sourceKind: 'gm',
				authorKind: 'human'
			});
			await refreshDerivedClaims(tx, owner.id, { entityIds: [z.id, a.id] });
		});
		const undoing = undoAcceptedProposal(db, {
			universeId: proposals[0]!.universeId,
			proposalId: proposals[0]!.id
		});
		await new Promise((resolve) => setTimeout(resolve, 600));
		release();
		await Promise.all([deriving, undoing]);

		// whichever came second left the graph derived from what the first one committed
		expect(await derivedIn(owner.id)).toEqual([]);
		expect(await refreshDerivedClaims(db, owner.id)).toMatchObject({ inserted: 0, removed: 0 });
	});
});
