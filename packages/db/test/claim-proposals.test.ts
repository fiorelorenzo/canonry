/**
 * LOR-1313: a proposal can assert a claim whose object is a value (`value_claim`), and a proposed
 * claim of either kind can carry an interval. Both reach canon through the one accept, which writes
 * one claim that names the proposal, is `ai_accepted`, and says where it came from; neither can be
 * written past what the world admits at the moment of the accept (a subject whose kind left the
 * predicate's domain, a value of the wrong type, an interval naming a session that is gone), and a
 * refusal writes nothing and leaves the proposal pending.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	closeDb,
	createProposalPlan,
	ProposalClaimRefusedError,
	undoAcceptedProposal,
	type Db,
	type ProposalRow
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { relationType } from '../src/schema/relation.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('proposed claims (LOR-1313)', () => {
	let db: Db;
	let universeId: string;
	let aldric: string;
	let watch: string;
	let valdoria: string;
	let session2: string;
	let statementId: string;
	let ageId: string;

	beforeAll(async () => {
		db = testDb();
		universeId = (await insertHomebrewUniverse(db)).id;
		const make = async (name: string, kind: keyof typeof SHIPPED_ENTITY_KIND_ID) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique(name.toLowerCase()),
					aliases: [],
					body: `${name} exists.`
				})
				.returning({ id: entity.id });
			return row!.id;
		};
		aldric = await make('Aldric', 'character');
		watch = await make('The Watch', 'faction');
		valdoria = await make('Valdoria', 'place');
		await make('Session one', 'session');
		session2 = await make('Session two', 'session');
		const [statement] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.key, 'statement'), isNull(relationType.universeId)));
		statementId = statement!.id;
		// A number predicate only a character can have, to refuse a place and a text.
		const [age] = await db
			.insert(relationType)
			.values({
				universeId,
				label: unique('age'),
				inverseLabel: 'age of',
				cardinality: 'many_to_one',
				objectKind: 'literal',
				valueType: 'number',
				allowedFrom: ['character'],
				allowedTo: []
			})
			.returning({ id: relationType.id });
		ageId = age!.id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function propose(input: {
		kind: 'value_claim' | 'relation';
		subject: string;
		predicateId: string;
		object?: string;
		patch: unknown;
		trigger?: 'tool' | 'import';
	}): Promise<ProposalRow> {
		const { proposals } = await createProposalPlan(db, {
			universeId,
			trigger: input.trigger ?? 'tool',
			origin: input.trigger === 'import' ? 'import' : 'mcp:Claude',
			summary: 'one claim',
			candidateCap: 1,
			estimatedCredits: 0,
			status: 'spent',
			candidates: [
				{
					kind: input.kind,
					targetEntityId: input.subject,
					relationTypeId: input.predicateId,
					relatedEntityId: input.object ?? null,
					rationale: 'because',
					evidence: [],
					patch: input.patch,
					rank: 0
				}
			]
		});
		return proposals[0]!;
	}

	const claimsOf = (proposalId: string) =>
		db.select().from(claim).where(eq(claim.proposalId, proposalId));

	it('writes a value claim that names its proposal, with the interval it carried', async () => {
		const pending = await propose({
			kind: 'value_claim',
			subject: aldric,
			predicateId: statementId,
			patch: {
				value: 'Aldric was dismissed.',
				lang: 'en',
				validFrom: 1,
				validTo: 2,
				validLabel: ' winter '
			}
		});
		expect(pending.origin).toBe('mcp:Claude');
		expect(await claimsOf(pending.id)).toEqual([]);

		const accepted = await acceptProposal(db, { proposalId: pending.id });
		expect(accepted.outcome).toBe('accepted');
		const [written] = await claimsOf(pending.id);
		expect(written).toMatchObject({
			subjectEntityId: aldric,
			predicateId: statementId,
			objectEntityId: null,
			objectLiteral: { value: 'Aldric was dismissed.', lang: 'en' },
			sourceKind: 'proposal',
			authorKind: 'ai_accepted',
			validFrom: 1,
			validTo: 2,
			validLabel: 'winter',
			status: 'active'
		});

		await undoAcceptedProposal(db, { universeId: pending.universeId, proposalId: pending.id });
		expect(await claimsOf(pending.id)).toEqual([]);
		const [back] = await db.select().from(proposal).where(eq(proposal.id, pending.id));
		expect(back?.outcome).toBe('pending');
	});

	it("says import when an import's proposal wrote it", async () => {
		const pending = await propose({
			kind: 'value_claim',
			trigger: 'import',
			subject: valdoria,
			predicateId: statementId,
			patch: { value: 'Valdoria is a free city.' }
		});
		await acceptProposal(db, { proposalId: pending.id });
		const [written] = await claimsOf(pending.id);
		expect(written).toMatchObject({ sourceKind: 'import', validFrom: null, validTo: null });
	});

	it('refuses, writing nothing, a claim the predicate does not admit any more', async () => {
		const wrongKind = await propose({
			kind: 'value_claim',
			subject: valdoria,
			predicateId: ageId,
			patch: { value: 40 }
		});
		const rejectedKind = await acceptProposal(db, { proposalId: wrongKind.id }).catch((e) => e);
		expect(rejectedKind).toBeInstanceOf(ProposalClaimRefusedError);
		expect(rejectedKind.violations).toEqual(['subjectNotInDomain']);

		const wrongType = await propose({
			kind: 'value_claim',
			subject: aldric,
			predicateId: ageId,
			patch: { value: 'forty' }
		});
		const rejectedType = await acceptProposal(db, { proposalId: wrongType.id }).catch((e) => e);
		expect(rejectedType).toBeInstanceOf(ProposalClaimRefusedError);
		expect(rejectedType.violations).toEqual(['valueTypeMismatch']);

		for (const refused of [wrongKind, wrongType]) {
			expect(await claimsOf(refused.id)).toEqual([]);
			const [row] = await db.select().from(proposal).where(eq(proposal.id, refused.id));
			expect(row?.outcome).toBe('pending');
		}
	});

	it('refuses an interval that is out of order or names a session the world does not have', async () => {
		const reversed = await propose({
			kind: 'value_claim',
			subject: aldric,
			predicateId: statementId,
			patch: { value: 'reversed', validFrom: 2, validTo: 1 }
		});
		const reversedError = await acceptProposal(db, { proposalId: reversed.id }).catch((e) => e);
		expect(reversedError).toBeInstanceOf(ProposalClaimRefusedError);
		expect(reversedError.violations).toEqual(['endsBeforeItStarts']);

		const missing = await propose({
			kind: 'value_claim',
			subject: aldric,
			predicateId: statementId,
			patch: { value: 'missing', validFrom: 2, validTo: 9 }
		});
		const missingError = await acceptProposal(db, { proposalId: missing.id }).catch((e) => e);
		expect(missingError).toBeInstanceOf(ProposalClaimRefusedError);
		expect(missingError.violations).toEqual(['sessionMissing']);
		expect(await claimsOf(missing.id)).toEqual([]);
		expect(session2).toBeTruthy();
	});

	it('gives a relation the interval its patch carries, and leaves one without a patch open', async () => {
		const [memberOf] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.key, 'member_of'), isNull(relationType.universeId)));
		const dated = await propose({
			kind: 'relation',
			subject: aldric,
			predicateId: memberOf!.id,
			object: watch,
			patch: { validFrom: 1, validTo: 2 }
		});
		await acceptProposal(db, { proposalId: dated.id });
		expect((await claimsOf(dated.id))[0]).toMatchObject({
			objectEntityId: watch,
			validFrom: 1,
			validTo: 2,
			sourceKind: 'proposal'
		});

		const [employs] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.key, 'employs'), isNull(relationType.universeId)));
		const open = await propose({
			kind: 'relation',
			subject: watch,
			predicateId: employs!.id,
			object: aldric,
			patch: {}
		});
		await acceptProposal(db, { proposalId: open.id });
		expect((await claimsOf(open.id))[0]).toMatchObject({ validFrom: null, validTo: null });
	});
});
