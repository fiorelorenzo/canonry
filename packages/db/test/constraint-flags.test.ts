/**
 * LOR-1306: constraint flags over claims. The rules themselves are `@canonry/canon`'s and are
 * tested there; this is what the database adds: the flag is a `flag` proposal of trigger `rules`
 * with both claims quoted, a dismissed flag stays dismissed, a flag the rules stop raising is
 * settled and not deleted, every writer of claims brings them up to date in its own transaction,
 * and "the reading is wrong" writes a correction.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	auditFlagOutcomes,
	closeDb,
	createProposalPlan,
	readingCorrections,
	lockDerivation,
	markReadingWrong,
	unmarkReadingWrong,
	ReadingCorrectionError,
	refreshConstraintFlags,
	refreshDerivedClaims,
	rejectProposal,
	ruleFlagOutcomes,
	setClaimInterval,
	sql,
	undoAcceptedProposal,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { readingCorrection } from '../src/schema/reading-correction.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { insertHomebrewUniverse, lockableTestDb, testDb, unique } from './helpers.js';

describe('constraint flags (LOR-1306)', () => {
	let db: Db;
	const predicate: Record<string, string> = {};

	beforeAll(async () => {
		db = testDb();
		const rows = await db.select().from(relationType).where(isNull(relationType.universeId));
		for (const row of rows) predicate[row.key] = row.id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world() {
		const owner = await insertHomebrewUniverse(db);
		const make = async (name: string, kind: keyof typeof SHIPPED_ENTITY_KIND_ID, body = '') =>
			(
				await db
					.insert(entity)
					.values({
						universeId: owner.id,
						kindId: SHIPPED_ENTITY_KIND_ID[kind],
						name,
						slug: unique(name.toLowerCase()),
						body: body || `${name} exists.`
					})
					.returning()
			)[0]!;
		return { universeId: owner.id, ownerId: owner.ownerUserId, make };
	}

	/** An entity claim, written inside the transaction a writer would use: lock, write, refresh. */
	async function say(
		universeId: string,
		key: string,
		subject: string,
		object: string,
		extra: Partial<typeof claim.$inferInsert> = {}
	): Promise<string> {
		return db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			const [row] = await tx
				.insert(claim)
				.values({
					universeId,
					subjectEntityId: subject,
					predicateId: predicate[key]!,
					objectEntityId: object,
					sourceKind: 'gm',
					authorKind: 'human',
					...extra
				})
				.returning({ id: claim.id });
			await refreshDerivedClaims(tx, universeId, { entityIds: [subject, object] });
			return row!.id;
		});
	}

	async function sayValue(
		universeId: string,
		key: string,
		subject: string,
		value: string | number,
		extra: Partial<typeof claim.$inferInsert> = {}
	): Promise<string> {
		return db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			const [row] = await tx
				.insert(claim)
				.values({
					universeId,
					subjectEntityId: subject,
					predicateId: predicate[key]!,
					objectLiteral: { value },
					sourceKind: 'gm',
					authorKind: 'human',
					...extra
				})
				.returning({ id: claim.id });
			await refreshConstraintFlags(tx, universeId, { entityIds: [subject] });
			return row!.id;
		});
	}

	const flagsOf = (universeId: string, outcome?: 'pending' | 'rejected' | 'superseded') =>
		db
			.select()
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.kind, 'flag'),
					eq(proposal.trigger, 'rules'),
					outcome ? eq(proposal.outcome, outcome) : undefined
				)
			);

	it('ships the status predicate the end-of-existence rule reads', async () => {
		const [status] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.id, predicate.status!));
		expect(status).toMatchObject({
			key: 'status',
			objectKind: 'literal',
			valueType: 'text',
			functional: true,
			temporal: true
		});
	});

	it('asks about a group two people are said to command, and drops the question when one stops', async () => {
		const { universeId, make } = await world();
		const guild = await make('Salt Guild', 'faction');
		const nives = await make('Nives', 'character');
		const ruggero = await make('Ruggero', 'character');
		await say(universeId, 'commands', nives.id, guild.id);
		const second = await say(universeId, 'commands', ruggero.id, guild.id);

		const [flag] = await flagsOf(universeId, 'pending');
		expect(flag).toMatchObject({ targetEntityId: guild.id });
		expect([nives.id, ruggero.id]).toContain(flag!.relatedEntityId);
		expect(flag!.rationale).toMatch(
			/^Salt Guild has more than one person in command: (Nives and Ruggero|Ruggero and Nives)\.$/
		);

		await db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			await tx.update(claim).set({ status: 'retracted' }).where(eq(claim.id, second));
			await refreshDerivedClaims(tx, universeId, { entityIds: [ruggero.id, guild.id] });
		});
		expect(await flagsOf(universeId, 'pending')).toEqual([]);
	});

	it('keeps a dismissed question about holders answered, and asks again only when somebody else holds it', async () => {
		const { universeId, ownerId, make } = await world();
		const guild = await make('Salt Guild', 'faction');
		const nives = await make('Nives', 'character');
		const ruggero = await make('Ruggero', 'character');
		const oria = await make('Oria', 'character');
		await say(universeId, 'commands', nives.id, guild.id);
		await say(universeId, 'commands', ruggero.id, guild.id);
		const third = await say(universeId, 'commands', oria.id, guild.id);
		const [trio, ...others] = await flagsOf(universeId, 'pending');
		expect(others).toEqual([]);
		expect((trio!.evidence as { claims: unknown[] }).claims).toHaveLength(3);
		await rejectProposal(db, { universeId, proposalId: trio!.id, decidedBy: ownerId });

		// One of the three goes: the two left were in the answer already.
		await db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			await tx.update(claim).set({ status: 'retracted' }).where(eq(claim.id, third));
			await refreshDerivedClaims(tx, universeId, { entityIds: [oria.id, guild.id] });
		});
		expect(await flagsOf(universeId, 'pending')).toEqual([]);

		// Somebody who was not in it is a new question.
		const lisa = await make('Lisa', 'character');
		await say(universeId, 'commands', lisa.id, guild.id);
		expect(await flagsOf(universeId, 'pending')).toHaveLength(1);
	});

	it('drops the question when one holder is written dead, though only that entry is touched', async () => {
		const { universeId, make } = await world();
		const guild = await make('Salt Guild', 'faction');
		const nives = await make('Nives', 'character');
		const ruggero = await make('Ruggero', 'character');
		await say(universeId, 'commands', nives.id, guild.id);
		await say(universeId, 'commands', ruggero.id, guild.id);
		expect(await flagsOf(universeId, 'pending')).toHaveLength(1);
		await sayValue(universeId, 'status', nives.id, 'dead');
		expect(await flagsOf(universeId, 'pending')).toEqual([]);
		// And it is not raised again by a write at the other holder, whose scoped read leaves Nives out.
		await sayValue(universeId, 'status', ruggero.id, 'wounded');
		expect(await flagsOf(universeId, 'pending')).toEqual([]);
	});

	it('raises a flag for two overlapping values, quoting both claims, as a rule-origin flag proposal', async () => {
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const valdoria = await make('Valdoria', 'place');
		const cairnmouth = await make('Cairnmouth', 'place');
		await say(universeId, 'located_in', aldric.id, valdoria.id, { validFrom: 1, validTo: 5 });
		expect(await flagsOf(universeId)).toEqual([]);
		const second = await say(universeId, 'located_in', aldric.id, cairnmouth.id, {
			validFrom: 5,
			validTo: 8
		});

		const [flag] = await flagsOf(universeId);
		expect(flag).toMatchObject({
			trigger: 'rules',
			kind: 'flag',
			outcome: 'pending',
			origin: 'rules',
			authorKind: 'human',
			targetEntityId: aldric.id,
			relatedEntityId: cairnmouth.id,
			planId: null,
			credits: 0
		});
		expect(flag!.rationale).toBe(
			'Aldric Vane is placed in Valdoria and in Cairnmouth at session 5, and neither is part of the other.'
		);
		const evidence = flag!.evidence as {
			rule: string;
			claims: { claimId: string; sourceKind: string; object: { entity: { name: string } } }[];
		};
		expect(evidence.rule).toBe('two_places');
		expect(evidence.claims.map((c) => c.object.entity.name)).toEqual(['Valdoria', 'Cairnmouth']);
		expect(evidence.claims.map((c) => c.claimId)).toContain(second);
		expect(flag!.flagKey).toMatch(/^two_places\|/);
	});

	it('raises nothing for a chain of part_of, which derives a second part_of that is not a conflict', async () => {
		const { universeId, make } = await world();
		const rat = await make('The Gilded Rat', 'place');
		const valdoria = await make('Valdoria', 'place');
		const reach = await make('The Sable Reach', 'place');
		await say(universeId, 'part_of', rat.id, valdoria.id);
		await say(universeId, 'part_of', valdoria.id, reach.id);
		const derived = await db
			.select()
			.from(claim)
			.where(and(eq(claim.universeId, universeId), eq(claim.sourceKind, 'derived')));
		expect(derived.some((c) => c.subjectEntityId === rat.id && c.objectEntityId === reach.id)).toBe(
			true
		);
		expect(await flagsOf(universeId)).toEqual([]);
	});

	it('is satisfied by containment that derivation found, and raises the flag when it goes', async () => {
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const rat = await make('The Gilded Rat', 'place');
		const valdoria = await make('Valdoria', 'place');
		const reach = await make('The Sable Reach', 'place');
		const ratIn = await say(universeId, 'located_in', aldric.id, rat.id);
		await say(universeId, 'located_in', aldric.id, reach.id);
		expect(await flagsOf(universeId, 'pending')).toHaveLength(1);
		const first = (await flagsOf(universeId, 'pending'))[0]!;

		// The rat is in Valdoria, which is in the Reach: Aldric is in one place, said twice.
		await say(universeId, 'part_of', rat.id, valdoria.id);
		await say(universeId, 'part_of', valdoria.id, reach.id);
		expect(await flagsOf(universeId, 'pending')).toEqual([]);
		const [settled] = await flagsOf(universeId, 'superseded');
		expect(settled!.id).toBe(first.id);
		expect(settled!.decidedAt).not.toBeNull();

		// Take the containment away again: the question is back, as a new flag, and the one that
		// was settled is not reopened.
		await db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			await tx
				.delete(claim)
				.where(
					and(eq(claim.subjectEntityId, valdoria.id), eq(claim.predicateId, predicate.part_of!))
				);
			await refreshDerivedClaims(tx, universeId, { entityIds: [valdoria.id, reach.id] });
		});
		const [again] = await flagsOf(universeId, 'pending');
		expect(again!.id).not.toBe(first.id);
		expect(again!.flagKey).toBe(first.flagKey);
		void ratIn;
	});

	it('keeps a dismissed flag dismissed while the same claims raise it, and keeps one id while pending', async () => {
		const { universeId, ownerId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		await sayValue(universeId, 'status', aldric.id, 'alive', { validFrom: 1 });
		await sayValue(universeId, 'status', aldric.id, 'wounded', { validFrom: 2 });
		const [flag] = await flagsOf(universeId, 'pending');
		expect(flag!.evidence).toMatchObject({ rule: 'functional_overlap' });

		await refreshConstraintFlags(db, universeId);
		expect((await flagsOf(universeId, 'pending')).map((f) => f.id)).toEqual([flag!.id]);

		await rejectProposal(db, {
			universeId: flag!.universeId,
			proposalId: flag!.id,
			reason: null,
			decidedBy: ownerId
		});
		await refreshConstraintFlags(db, universeId);
		await refreshConstraintFlags(db, universeId, { entityIds: [aldric.id] });
		expect(await flagsOf(universeId, 'pending')).toEqual([]);
		expect((await flagsOf(universeId)).map((f) => [f.id, f.outcome])).toEqual([
			[flag!.id, 'rejected']
		]);
	});

	it('refreshes the quote when a name changes, without a second flag', async () => {
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const a = await make('Valdoria', 'place');
		const b = await make('Cairnmouth', 'place');
		await say(universeId, 'located_in', aldric.id, a.id);
		await say(universeId, 'located_in', aldric.id, b.id);
		const [before] = await flagsOf(universeId, 'pending');
		await db.update(entity).set({ name: 'Cairnmouth Harbour' }).where(eq(entity.id, b.id));
		const result = await refreshConstraintFlags(db, universeId, { entityIds: [b.id] });
		expect(result).toMatchObject({ updated: 1, raised: 0 });
		const [after] = await flagsOf(universeId, 'pending');
		expect(after!.id).toBe(before!.id);
		expect(after!.rationale).toContain('Cairnmouth Harbour');
	});

	it('judges only the entries a write touched, and a write with no scope judges the universe', async () => {
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const bryn = await make('Bryn Oswald', 'character');
		const a = await make('Valdoria', 'place');
		const b = await make('Cairnmouth', 'place');
		await say(universeId, 'located_in', aldric.id, a.id);
		await say(universeId, 'located_in', aldric.id, b.id);
		expect(await flagsOf(universeId, 'pending')).toHaveLength(1);

		// A claim is removed past the writers, so nothing has been told: the flag is stale, and a
		// run over another entry leaves it as it is.
		await db
			.delete(claim)
			.where(and(eq(claim.subjectEntityId, aldric.id), eq(claim.objectEntityId, b.id)));
		await refreshConstraintFlags(db, universeId, { entityIds: [bryn.id] });
		expect(await flagsOf(universeId, 'pending')).toHaveLength(1);

		await refreshConstraintFlags(db, universeId, { entityIds: [aldric.id] });
		expect(await flagsOf(universeId, 'pending')).toEqual([]);
		expect(await flagsOf(universeId, 'superseded')).toHaveLength(1);
	});

	it('raises a flag when an accepted value claim says an entry has ended and another begins after it, and settles it on undo', async () => {
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const watch = await make('The Valdoria Watch', 'faction');
		await make('Session one', 'session');
		await make('Session two', 'session');
		await make('Session three', 'session');
		await make('Session four', 'session');
		await say(universeId, 'employs', watch.id, aldric.id, { validFrom: 3 });
		expect(await flagsOf(universeId)).toEqual([]);

		const { proposals } = await createProposalPlan(db, {
			universeId,
			trigger: 'tool',
			origin: 'mcp:Claude',
			summary: 'a status',
			candidateCap: 1,
			estimatedCredits: 0,
			status: 'spent',
			candidates: [
				{
					kind: 'value_claim',
					targetEntityId: aldric.id,
					relationTypeId: predicate.status!,
					relatedEntityId: null,
					rationale: 'He died in session two.',
					evidence: [],
					patch: { value: 'dead', lang: 'en', validFrom: 2 },
					rank: 0
				}
			]
		});
		await acceptProposal(db, { proposalId: proposals[0]!.id });
		const [flag] = await flagsOf(universeId, 'pending');
		expect(flag!.evidence).toMatchObject({ rule: 'acts_after_end', ending: 'dead' });
		expect(flag!.rationale).toBe(
			'Aldric Vane is marked \u201cdead\u201d from session 2, and The Valdoria Watch \u201cemploys\u201d Aldric Vane begins in session 3, after that.'
		);
		expect([flag!.targetEntityId, flag!.relatedEntityId]).toEqual([aldric.id, watch.id]);

		await undoAcceptedProposal(db, {
			universeId: proposals[0]!.universeId,
			proposalId: proposals[0]!.id
		});
		expect(await flagsOf(universeId, 'pending')).toEqual([]);
		expect((await flagsOf(universeId, 'superseded')).map((f) => f.id)).toEqual([flag!.id]);
	});

	it('raises the flag once when the two claims that make it are accepted at the same moment', async () => {
		// Each accept would see only its own claim if the writers did not queue on the derivation lock, and
		// the flag would be lost; and a flag raised by both would be two rows for one question.
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		await make('Session one', 'session');
		const { proposals } = await createProposalPlan(db, {
			universeId,
			trigger: 'tool',
			origin: 'mcp:Claude',
			summary: 'two statuses',
			candidateCap: 2,
			estimatedCredits: 0,
			status: 'spent',
			candidates: ['alive', 'wounded'].map((value, rank) => ({
				kind: 'value_claim' as const,
				targetEntityId: aldric.id,
				relationTypeId: predicate.status!,
				relatedEntityId: null,
				rationale: value,
				evidence: [],
				patch: { value, lang: 'en', validFrom: 1 },
				rank
			}))
		});
		await Promise.all(proposals.map((p) => acceptProposal(db, { proposalId: p.id })));
		const pending = await flagsOf(universeId, 'pending');
		expect(pending).toHaveLength(1);
		expect(pending[0]!.evidence).toMatchObject({ rule: 'functional_overlap' });
	});

	it('reads only what the touched entries need and still agrees with a run over the whole universe', async () => {
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const bryn = await make('Bryn Oswald', 'character');
		const watch = await make('The Watch', 'faction');
		const rat = await make('The Rat', 'place');
		const valdoria = await make('Valdoria', 'place');
		const reach = await make('The Reach', 'place');
		const brack = await make('Brack', 'place');
		const elsewhere = await make('Elsewhere', 'place');
		await make('Session one', 'session');
		await make('Session two', 'session');
		await make('Session three', 'session');
		// nested: no flag; not nested: a flag; a status that ends and a claim after it: a flag; a
		// second parent: a flag; and an unrelated pair of claims that are none.
		await say(universeId, 'part_of', rat.id, valdoria.id);
		await say(universeId, 'part_of', valdoria.id, reach.id);
		await say(universeId, 'located_in', aldric.id, rat.id, { validFrom: 1 });
		await say(universeId, 'located_in', aldric.id, reach.id, { validFrom: 1 });
		await say(universeId, 'located_in', bryn.id, rat.id, { validFrom: 1 });
		await say(universeId, 'located_in', bryn.id, elsewhere.id, { validFrom: 1 });
		await sayValue(universeId, 'status', aldric.id, 'dead', { validFrom: 2 });
		await say(universeId, 'employs', watch.id, aldric.id, { validFrom: 3 });
		await say(universeId, 'part_of', rat.id, brack.id);

		const pending = async () => (await flagsOf(universeId, 'pending')).map((f) => f.flagKey).sort();
		const before = await pending();
		const rules = (await flagsOf(universeId, 'pending')).map(
			(f) => (f.evidence as { rule: string }).rule
		);
		expect(rules.sort()).toEqual(['acts_after_end', 'functional_overlap', 'two_places']);

		// Every scope, one entry at a time and all together, and the whole universe: nothing is
		// raised, settled or rewritten that the writers had not already, so the reads agree.
		for (const scope of [
			[aldric.id],
			[bryn.id],
			[watch.id],
			[rat.id],
			[valdoria.id],
			[reach.id],
			[brack.id],
			[elsewhere.id],
			undefined
		]) {
			const result = await refreshConstraintFlags(db, universeId, scope && { entityIds: scope });
			expect(result, String(scope)).toMatchObject({ raised: 0, resolved: 0, updated: 0 });
			expect(await pending()).toEqual(before);
		}
		const all = await refreshConstraintFlags(db, universeId);
		expect(all.raising).toBe(before.length);
	});

	it('follows an interval the GM changes', async () => {
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const a = await make('Valdoria', 'place');
		const b = await make('Cairnmouth', 'place');
		await make('Session one', 'session');
		await make('Session two', 'session');
		await make('Session three', 'session');
		const first = await say(universeId, 'located_in', aldric.id, a.id, {
			validFrom: 1,
			validTo: 2
		});
		await say(universeId, 'located_in', aldric.id, b.id, { validFrom: 3 });
		expect(await flagsOf(universeId, 'pending')).toEqual([]);

		await setClaimInterval(db, {
			universeId,
			claimIds: [first],
			interval: { validFrom: 1, validTo: 3 }
		});
		expect(await flagsOf(universeId, 'pending')).toHaveLength(1);
		await setClaimInterval(db, {
			universeId,
			claimIds: [first],
			interval: { validFrom: 1, validTo: 2 }
		});
		expect(await flagsOf(universeId, 'pending')).toEqual([]);
	});

	it('flags a legacy claim that breaks its predicate, which the database would refuse today', async () => {
		const { universeId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const rat = await make('The Gilded Rat', 'place');
		// The trigger that refuses it is bypassed for this one transaction, as a row that was copied
		// in before the trigger existed (B14) is: a place cannot be located in a character.
		const raw = lockableTestDb();
		try {
			await raw.transaction(async (tx) => {
				await tx.execute(sql`set local session_replication_role = replica`);
				await tx.insert(claim).values({
					universeId,
					subjectEntityId: rat.id,
					predicateId: predicate.located_in!,
					objectEntityId: aldric.id,
					sourceKind: 'gm',
					authorKind: 'human'
				});
			});
		} finally {
			await closeDb(raw);
		}
		await refreshConstraintFlags(db, universeId);
		const [flag] = await flagsOf(universeId, 'pending');
		expect(flag!.evidence).toMatchObject({
			rule: 'domain_range',
			violations: ['subjectNotInDomain', 'objectNotInRange'],
			constraint: { subjectKind: 'place', objectKind: 'character' }
		});
		expect(flag!.rationale).toContain('does not fit');
	});

	it('reports rule flags apart from the audit\u2019s, with what each stood on and how it ended', async () => {
		const { universeId, ownerId, make } = await world();
		const aldric = await make('Aldric Vane', 'character');
		const a = await make('Valdoria', 'place');
		const b = await make('Cairnmouth', 'place');
		const c = await make('Brack', 'place');
		await say(universeId, 'located_in', aldric.id, a.id);
		await say(universeId, 'located_in', aldric.id, b.id);
		await say(universeId, 'located_in', aldric.id, c.id);
		const flags = await flagsOf(universeId, 'pending');
		expect(flags).toHaveLength(3);
		await rejectProposal(db, {
			universeId: flags[0]!.universeId,
			proposalId: flags[0]!.id,
			reason: null,
			decidedBy: ownerId
		});

		const rows = await ruleFlagOutcomes(db, { universeId, sinceDays: 0 });
		expect(rows.map((row) => row.outcome).sort()).toEqual(['pending', 'pending', 'rejected']);
		expect(rows.every((row) => row.rule === 'two_places')).toBe(true);
		expect(rows[0]!.premiseSources).toEqual(['gm', 'gm']);
		// The audit's position metric is about the audit: a rule's flag has no position.
		expect(await auditFlagOutcomes(db, { universeId, sinceDays: 0 })).toEqual([]);
	});

	describe('"the reading is wrong"', () => {
		async function readingWorld() {
			const base = await world();
			const aldric = await base.make('Aldric Vane', 'character');
			const watch = await base.make('The Valdoria Watch', 'faction');
			const a = await base.make('Valdoria', 'place');
			const b = await base.make('Cairnmouth', 'place');
			const body = 'Aldric holds the harbour. Later he is said to guard Cairnmouth.';
			const [rev] = await db
				.insert(revision)
				.values({
					universeId: base.universeId,
					entityId: aldric.id,
					authorKind: 'human',
					authorUserId: base.ownerId,
					name: 'Aldric Vane',
					aliases: [],
					body
				})
				.returning({ id: revision.id });
			await db.update(entity).set({ body }).where(eq(entity.id, aldric.id));
			const sentence = 'Later he is said to guard Cairnmouth.';
			const spanStart = body.indexOf(sentence);
			await say(base.universeId, 'located_in', aldric.id, a.id);
			const read = await say(base.universeId, 'located_in', aldric.id, b.id, {
				sourceKind: 'reading',
				sourceRevisionId: rev!.id,
				spanStart,
				spanEnd: spanStart + sentence.length
			});
			const [flag] = await flagsOf(base.universeId, 'pending');
			return { ...base, aldric, watch, a, b, read, sentence, flag: flag!, revisionId: rev!.id };
		}

		it('quotes the sentence a reading came from, and says who said the other claim', async () => {
			const w = await readingWorld();
			const evidence = w.flag.evidence as {
				claims: { sourceKind: string; quote: { text: string; entityName: string } | null }[];
			};
			expect(evidence.claims.map((c) => c.sourceKind).sort()).toEqual(['gm', 'reading']);
			const quoted = evidence.claims.find((c) => c.sourceKind === 'reading')!;
			expect(quoted.quote).toMatchObject({ text: w.sentence, entityName: 'Aldric Vane' });
			expect(evidence.claims.find((c) => c.sourceKind === 'gm')!.quote).toBeNull();
		});

		it('retracts the claim, writes the correction, dismisses the flag with that reason and settles the rest', async () => {
			const w = await readingWorld();
			await markReadingWrong(db, {
				universeId: w.universeId,
				flagProposalId: w.flag.id,
				claimId: w.read,
				decidedBy: w.ownerId
			});
			const [retracted] = await db.select().from(claim).where(eq(claim.id, w.read));
			expect(retracted!.status).toBe('retracted');
			const [flag] = await db.select().from(proposal).where(eq(proposal.id, w.flag.id));
			expect(flag).toMatchObject({
				outcome: 'rejected',
				rejectReason: 'reading_wrong',
				decidedBy: w.ownerId
			});
			expect(await flagsOf(w.universeId, 'pending')).toEqual([]);
			const [correction] = await db
				.select()
				.from(readingCorrection)
				.where(eq(readingCorrection.universeId, w.universeId));
			expect(correction).toMatchObject({
				entityId: w.aldric.id,
				subjectEntityId: w.aldric.id,
				predicateId: predicate.located_in,
				objectEntityId: w.b.id,
				flagProposalId: w.flag.id
			});
			expect(correction!.sentenceHash).toMatch(/^[0-9a-f]{32}$/);
			// What the reading pass holds a new reading against before it writes a claim.
			expect(await readingCorrections(db, w.aldric.id)).toMatchObject([
				{
					lapsed: false,
					entityId: w.aldric.id,
					subjectEntityId: w.aldric.id,
					predicateId: predicate.located_in,
					objectEntityId: w.b.id,
					objectLiteral: null
				}
			]);
		});

		it('refuses a claim that was not read, a claim that is not the flag\u2019s, and a flag already answered', async () => {
			const w = await readingWorld();
			const evidence = w.flag.evidence as { claims: { claimId: string; sourceKind: string }[] };
			const stated = evidence.claims.find((c) => c.sourceKind === 'gm')!.claimId;
			const code = async (claimId: string, flagProposalId = w.flag.id) => {
				try {
					await markReadingWrong(db, { universeId: w.universeId, flagProposalId, claimId });
					return 'ok';
				} catch (err) {
					if (err instanceof ReadingCorrectionError) return err.code;
					throw err;
				}
			};
			expect(await code(stated)).toBe('notAReading');
			expect(await code(w.watch.id)).toBe('claimNotInFlag');
			expect(await code(w.read, w.watch.id)).toBe('flagNotFound');
			expect(
				await db
					.select()
					.from(readingCorrection)
					.where(eq(readingCorrection.universeId, w.universeId))
			).toEqual([]);
			await markReadingWrong(db, {
				universeId: w.universeId,
				flagProposalId: w.flag.id,
				claimId: w.read
			});
			expect(await code(w.read)).toBe('flagNotOpen');
		});

		it('is undone whole: the claim holds, the correction goes and the question is asked again', async () => {
			const w = await readingWorld();
			const answer = { universeId: w.universeId, flagProposalId: w.flag.id };
			await markReadingWrong(db, { ...answer, claimId: w.read });
			await unmarkReadingWrong(db, answer);

			const [restored] = await db.select().from(claim).where(eq(claim.id, w.read));
			expect(restored!.status).toBe('active');
			expect(await readingCorrections(db, w.aldric.id)).toEqual([]);
			expect((await flagsOf(w.universeId, 'pending')).map((flag) => flag.id)).toEqual([w.flag.id]);
			await expect(unmarkReadingWrong(db, answer)).rejects.toMatchObject({ code: 'notCorrected' });
		});

		it('cannot be undone once the entry was saved without the reading', async () => {
			const w = await readingWorld();
			const answer = { universeId: w.universeId, flagProposalId: w.flag.id };
			await markReadingWrong(db, { ...answer, claimId: w.read });
			await db.insert(revision).values({
				universeId: w.universeId,
				entityId: w.aldric.id,
				authorKind: 'human',
				authorUserId: w.ownerId,
				name: 'Aldric Vane',
				aliases: [],
				body: 'Aldric holds the harbour.'
			});

			await expect(unmarkReadingWrong(db, answer)).rejects.toMatchObject({ code: 'textChanged' });
			const [claimRow] = await db.select().from(claim).where(eq(claim.id, w.read));
			expect(claimRow!.status).toBe('retracted');
		});
	});
});
