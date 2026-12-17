/**
 * LOR-1306: the constraint eval (`@canonry/eval`) through the real pipeline. Each case writes the
 * world's claims plus its own to Postgres the way a writer of claims does (the derivation lock, the
 * claim, `refreshDerivedClaims`, which brings the flags up to date in the same transaction), reads
 * the flags the rules raised back from the `flag` proposals, and holds them to what the case
 * expects. The pure rule library passes the same corpus in `packages/eval`; this is the same
 * answer with derivation, storage and the shipped catalogue in between, which is also what keeps
 * the eval's copy of the shipped predicates honest.
 */
import { randomUUID } from 'node:crypto';
import {
	and,
	closeDb,
	createDb,
	eq,
	isNull,
	lockDerivation,
	refreshDerivedClaims,
	sql,
	type Db
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	proposal,
	relationType,
	revision,
	universe,
	user
} from '@canonry/db/schema';
import { isRuleFlagEvidence } from '@canonry/canon';
import {
	AUDIT_GOLD_CLAIM_FORMS,
	SHIPPED_CONSTRAINT_PREDICATES,
	constraintWorlds,
	labelOf,
	runConstraintEval,
	type ConstraintDetector,
	type DetectedFlag
} from '@canonry/eval';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('the constraint eval, through Postgres (LOR-1306)', () => {
	// One connection: the legacy claims are written past the claim trigger for one transaction
	// (`set local session_replication_role`), and the pool must hand that transaction its own.
	let db: Db;
	let ownerId: string;
	const predicateIds = new Map<string, string>();

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 1 });
		ownerId = unique('constraint-eval-owner');
		await db.insert(user).values({ id: ownerId, name: 'GM', email: `${ownerId}@example.test` });
		const rows = await db.select().from(relationType).where(isNull(relationType.universeId));
		for (const row of rows) predicateIds.set(row.key, row.id);
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.ownerUserId, ownerId));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	it('holds the eval\u2019s copy of the shipped predicates to the migrations', async () => {
		const rows = await db.select().from(relationType).where(isNull(relationType.universeId));
		for (const copy of SHIPPED_CONSTRAINT_PREDICATES) {
			const row = rows.find((r) => r.key === copy.key);
			expect(row, copy.key).toBeDefined();
			expect(
				{
					objectKind: row!.objectKind,
					valueType: row!.valueType,
					functional: row!.functional,
					temporal: row!.temporal,
					allowedFrom: [...row!.allowedFrom].sort(),
					allowedTo: [...row!.allowedTo].sort()
				},
				copy.key
			).toEqual({
				objectKind: copy.objectKind,
				valueType: copy.valueType,
				functional: copy.functional,
				temporal: copy.temporal,
				allowedFrom: [...copy.allowedFrom].sort(),
				allowedTo: [...copy.allowedTo].sort()
			});
		}
		// and it is not missing one: every shipped predicate that is one-valued or holds over time
		const copied = new Set(SHIPPED_CONSTRAINT_PREDICATES.map((p) => p.key));
		expect(rows.filter((r) => !copied.has(r.key)).map((r) => r.key)).toEqual([]);
	});

	const detector: ConstraintDetector = async ({ world, claims }) => {
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: ownerId, name: world.name, slug: unique('eval'), kind: 'homebrew' })
			.returning({ id: universe.id });
		const universeId = uni!.id;
		const idBySlug = new Map<string, string>();
		for (const e of world.entities) {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[e.kind],
					name: e.name,
					slug: e.slug
				})
				.returning({ id: entity.id });
			idBySlug.set(e.slug, row!.id);
		}
		// Every claim the way a writer writes one, in its own transaction, so the flags are
		// brought up to date incrementally, claim by claim.
		for (const spec of claims) {
			const subjectId = idBySlug.get(spec.subject)!;
			const objectId = spec.object !== undefined ? idBySlug.get(spec.object)! : null;
			await db.transaction(async (tx) => {
				await lockDerivation(tx, universeId);
				if (spec.legacy) await tx.execute(sql`set local session_replication_role = replica`);
				// A reading is the machine's reading of a sentence, so it has the sentence.
				const sentence = 'The sentence it was read from.';
				const [source] =
					spec.source === 'reading'
						? await tx
								.insert(revision)
								.values({
									universeId,
									entityId: subjectId,
									authorKind: 'human',
									authorUserId: ownerId,
									name: spec.subject,
									aliases: [],
									body: sentence
								})
								.returning({ id: revision.id })
						: [];
				await tx.insert(claim).values({
					universeId,
					subjectEntityId: subjectId,
					predicateId: predicateIds.get(spec.predicate)!,
					objectEntityId: objectId,
					objectLiteral: spec.value !== undefined ? { value: spec.value } : null,
					sourceKind: source ? 'reading' : 'gm',
					...(source
						? { sourceRevisionId: source.id, spanStart: 0, spanEnd: sentence.length }
						: {}),
					authorKind: 'human',
					validFrom: spec.validFrom ?? null,
					validTo: spec.validTo ?? null
				});
				if (spec.legacy) await tx.execute(sql`set local session_replication_role = origin`);
				await refreshDerivedClaims(tx, universeId, {
					entityIds: objectId ? [subjectId, objectId] : [subjectId]
				});
			});
		}
		const flags = await db
			.select({ evidence: proposal.evidence })
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.trigger, 'rules'),
					eq(proposal.outcome, 'pending')
				)
			);
		return flags.flatMap(({ evidence }): DetectedFlag[] =>
			isRuleFlagEvidence(evidence)
				? [
						{
							rule: evidence.rule,
							about: evidence.subject.name,
							claims: evidence.claims.map((c) =>
								labelOf({
									subject: c.subject.name,
									predicate: c.predicate.key,
									object:
										'entity' in c.object ? c.object.entity.name : JSON.stringify(c.object.value),
									validFrom: c.validFrom,
									validTo: c.validTo
								})
							)
						}
					]
				: []
		);
	};

	it('raises the planted contradiction and each synthetic one, and nothing else, case by case', async () => {
		const report = await runConstraintEval(constraintWorlds, detector, AUDIT_GOLD_CLAIM_FORMS);
		for (const score of report.cases) {
			expect(score, score.caseId).toMatchObject({ missed: [], extra: [] });
		}
		expect(report).toMatchObject({
			plantedFound: 1,
			plantedTotal: 1,
			syntheticFound: 3,
			syntheticTotal: 3,
			casesWithExtraFlags: 0
		});
	}, 240_000);
});
