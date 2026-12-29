/**
 * Integration tests for `createCanonSaveJobQueue` (the wiring `scheduleCanonSaveJob` uses)
 * against the real database, with a `MockLanguageModelV4` standing in for the AI Gateway -
 * this box has no `AI_GATEWAY_*` credentials, so this is the same seam
 * `packages/copilot/src/propagate.test.ts` and `audit.test.ts` already use for a live
 * model call, injected through the same `ModelFactory`/`GatewayWrapper` shape
 * `#lib/server/copilot.ts` wires to the real gateway in production.
 *
 * Fixture mirrors `packages/copilot/src/audit.test.ts`'s own contradiction case (Aldric
 * Vane vs Cairnmouth, "who led the watch through the second freeze") on purpose: the same
 * edit has to produce both a propagation candidate (Aldric is named by mention) and an
 * audit pair, which is exactly what "both engines" needs to demonstrate in one save.
 *
 * Issue #115: the queue's state now lives in Postgres (`canon_save_job`,
 * `packages/db/src/schema/queue.ts`), not one process's memory, so the tests below that
 * exercise coalescing, the lease and the attempt cap talk to that table directly - either
 * by reading it after `waitForIdle()`, or by inserting a row that simulates a worker that
 * already claimed a job and then crashed, which is not otherwise reachable through the
 * public `schedule()`/`waitForIdle()` surface.
 *
 * Runs against `TEST_DATABASE_URL` (never the shared dev database - see this repo's own
 * `TEST_DB_SUFFIX` convention), each test its own uniquely-slugged universe.
 */
import { randomUUID } from 'node:crypto';
import {
	acceptProposal,
	and,
	closeDb,
	createDb,
	createProposalPlan,
	desc,
	eq,
	recordProposalDiff,
	sql,
	upsertTextModel,
	type Db
} from '@canonry/db';
import { clearModelCache, resolveModel } from '@canonry/ai';
import type { GatewayWrapper, ModelFactory } from '@canonry/copilot';
import {
	canonSaveJob,
	claim,
	entity,
	modelCall,
	modelConfig,
	proposal,
	proposalPlan,
	lorePoint,
	revision,
	universe,
	universeIndexBackfill,
	user
} from '@canonry/db/schema';
import { MockEmbeddingModelV4, MockLanguageModelV4 } from 'ai/test';
import type { EmbeddingModel, LanguageModel } from 'ai';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	embeddingDimensionsFor,
	resolveOwnCanon,
	retrieveForUniverse,
	type EmbeddingModelFactory
} from '@canonry/indexing';
import { embeddingModelKey } from '@canonry/vector';
import {
	createCanonSaveJobQueue,
	scheduleIndexAfterAccept,
	type CanonSaveJobQueue,
	type CanonSaveJobQueueOptions,
	type EngineOutcome,
	type IndexOutcome
} from './canon-save.js';
import {
	claimNextCanonSaveJob,
	completeCanonSaveJob,
	entitiesSkippedForNoEmbeddingModel,
	scheduleCanonSaveJobRow,
	scheduleEntityIndexJobRow,
	scheduleReadingPassRows
} from './store.js';
import {
	completeIndexBackfill,
	enqueueMissingPointBackfills,
	enqueueRetriesForDeadLetteredBackfills,
	fanOutIndexBackfill,
	MISSING_POINTS_REASON,
	requeueIndexBackfill,
	resumeIndexBackfill,
	RETRY_AFTER_DEAD_LETTER_REASON,
	type BackfillLease,
	type UniverseIndexBackfillRow
} from './backfill-store.js';
import { createIndexBackfills } from './canon-save-backfill.js';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

/** `Promise.withResolvers` instead of `new Promise((resolve) => setTimeout(...))`
 * throughout this file - every wait below is either injected model latency
 * (`combinedCheapModel`'s `delayMs`) or a poll against real claim/lease/dead-letter
 * timing in Postgres, genuine async behaviour fake timers cannot stand in for (this
 * file's own long-standing "real timers, on purpose" convention). */
function delay(ms: number): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	setTimeout(resolve, ms);
	return promise;
}

function usage(inputTotal: number, outputTotal: number) {
	return {
		inputTokens: {
			total: inputTotal,
			noCache: inputTotal,
			cacheRead: undefined,
			cacheWrite: undefined
		},
		outputTokens: { total: outputTotal, text: outputTotal, reasoning: undefined }
	};
}

/** One cheap-purpose mock that answers both calls `planPropagation` and `runAudit` make
 * (both resolve `purpose: 'cheap'` - see `propagate.ts`/`audit.ts`): the ranking prompt
 * asks "Entry edited: ..." for a summary and per-candidate rationale, the audit prompt
 * asks "Do these two statements disagree?" for a verdict. Distinguishing on prompt text
 * mirrors `propagate.test.ts`'s own `dynamicRankingModel`, which reads real candidate ids
 * back out of the prompt rather than hand-picking an answer. `delayMs` (default 0) is what
 * lets the "follow-up during a run" test observe a job sitting in `claimed` before it
 * finishes - genuine async latency, not a fake timer, matching this file's own "real
 * timers, on purpose" convention. */
const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;

function combinedCheapModel(delayMs = 0): LanguageModel {
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async (options) => {
			if (delayMs > 0) await delay(delayMs);
			const promptText = JSON.stringify(options.prompt);
			if (promptText.includes('disagree')) {
				const object = {
					first: '',
					second: '',
					disagree: true,
					topic: 'who led the watch through the second freeze'
				};
				return {
					content: [{ type: 'text', text: JSON.stringify(object) }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: usage(60, 20),
					warnings: []
				};
			}
			const ids = Array.from(new Set(Array.from(promptText.matchAll(UUID_RE)).map((m) => m[0])));
			const object = {
				summary: `This change touches ${ids.length} entries.`,
				affected: ids.map((id) => ({
					entityId: id,
					because: 'c1',
					rationale: 'Because it is affected.'
				}))
			};
			return {
				content: [{ type: 'text', text: JSON.stringify(object) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: usage(80, 40),
				warnings: []
			};
		}
	}) as unknown as LanguageModel;
}

const IDENTITY_GATEWAY: GatewayWrapper = (model) => model;

function modelFactoryFor(cheap: LanguageModel): ModelFactory {
	return () => cheap;
}

/** Issue #164: no `AI_GATEWAY_*` credentials in this box either, so the index engine's
 * embedder is a scripted stand-in too - same hashing trick `@canonry/indexing`'s own
 * `hashingEmbedder` uses, parameterised to whatever width the suite's active `'embedding'`
 * `model_config` row (migration 0025's seed) actually resolves to, so a vector
 * never has another width than the model's. */
function fakeEmbedVector(text: string, dims: number): number[] {
	const vector = new Array(dims).fill(0) as number[];
	const tokens = text
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, ' ')
		.split(/\s+/)
		.filter((token) => token.length > 0);
	for (const token of tokens) {
		let hash = 2166136261;
		for (let i = 0; i < token.length; i++) {
			hash ^= token.charCodeAt(i);
			hash = Math.imul(hash, 16777619);
		}
		const bucket = Math.abs(hash) % dims;
		vector[bucket] = (vector[bucket] ?? 0) + 1;
	}
	const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
	return norm > 0 ? vector.map((v) => v / norm) : vector;
}

function fakeEmbeddingModelFactory(): EmbeddingModelFactory {
	return (resolved) => {
		const dims = embeddingDimensionsFor(resolved.provider, resolved.modelId);
		return new MockEmbeddingModelV4({
			doEmbed: async (options) => ({
				embeddings: options.values.map((text) => fakeEmbedVector(text, dims)),
				usage: { tokens: options.values.join(' ').length },
				warnings: []
			})
		}) as unknown as EmbeddingModel;
	};
}

/** Every other test in this file never wires a real embedding gateway - this factory is
 * never called for them (`runIndexEngine` resolves the embedding model and checks
 * `oldBody !== newBody` before ever reaching it, and every save below that changes a body
 * still only exercises the caught, contained `error` path this throw produces), so the
 * default keeps the suite from writing points except in the tests below that ask to. */
const NO_EMBEDDING_MODEL_FACTORY: EmbeddingModelFactory = () => {
	throw new Error('no embedding gateway wired in this test');
};

type CanonSaveJobRow = typeof canonSaveJob.$inferSelect;

/** Polls a known row id until `predicate` matches - what every test below uses instead of
 * a fixed sleep, since claim/reclaim/dead-letter timing is genuine async latency (a real
 * poll interval against a real database), not something fake timers can stand in for. */
async function waitForRow(
	conn: Db,
	id: string,
	predicate: (row: CanonSaveJobRow) => boolean,
	timeoutMs = 3000
): Promise<CanonSaveJobRow> {
	const start = Date.now();
	for (;;) {
		const [row] = await conn.select().from(canonSaveJob).where(eq(canonSaveJob.id, id));
		if (row && predicate(row)) return row;
		if (Date.now() - start > timeoutMs) {
			throw new Error(
				`waitForRow: canon_save_job ${id} never matched within ${timeoutMs}ms (last status: ${row?.status ?? 'missing'})`
			);
		}
		await delay(15);
	}
}

/** Same, scoped to (universe, entity) instead of a known id - for the coalescing tests,
 * where the row's id is only known after the burst has already merged into it. */
async function waitForEntityRow(
	conn: Db,
	universeId: string,
	entityId: string,
	predicate: (row: CanonSaveJobRow) => boolean,
	timeoutMs = 3000
): Promise<CanonSaveJobRow> {
	const start = Date.now();
	for (;;) {
		const rows = await conn
			.select()
			.from(canonSaveJob)
			.where(and(eq(canonSaveJob.universeId, universeId), eq(canonSaveJob.entityId, entityId)))
			.orderBy(desc(canonSaveJob.updatedAt));
		const match = rows.find(predicate);
		if (match) return match;
		if (Date.now() - start > timeoutMs) {
			throw new Error(`waitForEntityRow: no matching canon_save_job row within ${timeoutMs}ms`);
		}
		await delay(15);
	}
}

describe('createCanonSaveJobQueue (SPEC.md §5.1/§5.2: propagation and audit on save)', () => {
	let db: Db;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 1 });
		// #193's convention, for `model_config` rather than `image_model_config`: this file is
		// the one that deactivates and swaps the shared active `embedding` row, and it is not
		// alone in `apps/web` in reading it. `relation-label-embedder.test.ts` and
		// `import-similarity.test.ts` both resolve the `embedding` purpose through
		// `onboarding.ts`, and while this file has the row deactivated that resolution throws,
		// falls back to the network-free stand-in and records no `createGatewayEmbedder` call,
		// so their which-embedder and billing assertions read `[]` and fail. Measured rather
		// than guessed, twice: deactivating the row in the first file's own `beforeAll` fails
		// exactly the two assertions that failed in a real run of the whole suite, and running
		// the whole suite with the lock removed from both fails the third file's #309 billing
		// assertion, which is how that one was found at all. `params-merge.test.ts` already
		// takes this lock for the same table, so the four queue rather than race. A fifth,
		// `backfill-report.test.ts`, takes it for a different table (LOR-1371): this file's
		// queues sweep, claim and settle `universe_index_backfill` over every universe in it,
		// which is what moved that file's own rows under it. Each of the files taking it holds
		// a single connection (`max: 1`), which is what makes a session-scoped lock mean
		// anything.
		//
		// **The explicit hook timeout below is part of the lock, not decoration.** This file
		// holds the lock for about 13.5 seconds of its run (measured), and vitest's default
		// `hookTimeout` is 10 seconds, so a file whose `beforeAll` waits for it fails the whole
		// *file* with `Hook timed out in 10000ms` and reports its tests skipped rather than
		// waiting its turn. Forced and observed rather than reasoned about: holding this lock for
		// 12s here and running `params-merge.test.ts` alongside kills one of the two files
		// outright, which is exactly the shape of the intermittent "1 file failed, 3 skipped" run
		// that first showed up. Every `beforeAll` that takes this lock carries a timeout longer
		// than the longest holder's run.
		await db.execute(sql`select pg_advisory_lock(hashtext('model_config'), 0)`);
		// One active model_config row for 'cheap', shared with whichever other suite in this
		// same test run claims it first - see packages/copilot/src/audit.test.ts's own
		// comment: the unique index is on (purpose) where active, and racing to create it is
		// expected, not a bug, since only *some* active row needs to exist.
		try {
			await db.insert(modelConfig).values({
				purpose: 'cheap',
				provider: 'test-provider',
				modelId: unique('test-cheap'),
				active: true,
				params: {}
			});
		} catch {
			// Another suite already provided one.
		}
		// Long enough to outwait any other holder of the lock above; see that comment.
	}, 120_000);

	afterAll(async () => {
		await db.execute(sql`select pg_advisory_unlock(hashtext('model_config'), 0)`);
		await closeDb(db);
	});

	async function fixture(overrides: Partial<typeof universe.$inferInsert> = {}) {
		const [owner] = await db
			.insert(user)
			.values({
				id: unique('user'),
				name: 'Test GM',
				email: `${unique('user')}@canonry.invalid`,
				emailVerified: true
			})
			.returning();
		if (!owner) throw new Error('user insert returned no row');
		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: owner.id,
				name: 'Test Universe',
				slug: unique('universe'),
				kind: 'homebrew',
				...overrides
			})
			.returning();
		if (!world) throw new Error('universe insert returned no row');
		return { owner, world };
	}

	// A queue instance per test, isolated from the production singleton and from each
	// other, with a short debounce and a fast poll interval - real timers, on purpose:
	// this exercises the real database and a real (mocked) model call, genuine I/O whose
	// duration deterministic fake-timer control cannot stand in for.
	//
	// Issue #709's sweep never runs on its own here. Every instance in this file shares one
	// database, so a sweep would enqueue a backfill for whatever universe another test has left
	// unindexed and fan out index jobs into it mid-assertion. The backfill tests below drive
	// `sweepIndexBackfills()` by hand, scoped to their own universe (`backfillUniverseId`), which
	// also keeps "the trigger fired" and "the catch-up ran" separately observable.
	function testQueue(
		overrides: Partial<CanonSaveJobQueueOptions> = {},
		cheap: LanguageModel = combinedCheapModel()
	): CanonSaveJobQueue {
		return createCanonSaveJobQueue({
			debounceMs: 80,
			maxConcurrent: 2,
			pollIntervalMs: 10,
			leaseMs: 5000,
			maxAttempts: 5,
			backfillSweepIntervalMs: Number.POSITIVE_INFINITY,
			backfillPollIntervalMs: 10,
			backfillLeaseMs: 5000,
			// Production is 5s and 10s. What a test has to prove is that the stagger is applied and
			// that a pass comes back to verify, not that either number is spent in real seconds.
			backfillStaggerMs: 300,
			backfillVerifyDelayMs: 100,
			db,
			modelFactory: modelFactoryFor(cheap),
			gateway: IDENTITY_GATEWAY,
			embeddingModelFactory: NO_EMBEDDING_MODEL_FACTORY,
			...overrides
		});
	}

	it('runs both engines on a human save, writes only pending proposals, and never touches canon (guardrail 1)', async () => {
		const { owner, world } = await fixture();

		const aldricBody =
			'Dismissed from the watch in the thaw after the Sable Winter, he now answers to ' +
			'the Ashen Ledger.';
		const [aldric] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric Vane',
				slug: unique('aldric'),
				aliases: [
					{ text: 'Captain Vane', language: 'en' },
					{ text: 'the broken captain', language: 'en' }
				],
				body: aldricBody
			})
			.returning();
		if (!aldric) throw new Error('entity insert returned no row');

		const cairnmouthOldBody =
			'A fishing town two days up the coast. A third of it starved in the Sable Winter ' +
			'when the Sable Reach froze, and the rest remember exactly who did not come.';
		const [cairnmouth] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'Cairnmouth',
				slug: unique('cairnmouth'),
				aliases: [],
				body: cairnmouthOldBody
			})
			.returning();
		if (!cairnmouth) throw new Error('entity insert returned no row');

		const newBody =
			`${cairnmouthOldBody} Captain Vane led the watch through the second freeze, ` +
			'the winter after the thaw.';

		// What the real edit route does before it ever calls `scheduleCanonSaveJob`: one
		// human revision, committed together with the entity's own body.
		await db.transaction(async (tx) => {
			await tx.insert(revision).values({
				universeId: world.id,
				entityId: cairnmouth.id,
				authorKind: 'human',
				authorUserId: owner.id,
				name: cairnmouth.name,
				aliases: cairnmouth.aliases,
				body: newBody
			});
			await tx.update(entity).set({ body: newBody }).where(eq(entity.id, cairnmouth.id));
		});

		const queue = testQueue();
		queue.schedule({
			universeId: world.id,
			entityId: cairnmouth.id,
			entityName: cairnmouth.name,
			userId: owner.id,
			oldBody: cairnmouthOldBody,
			newBody,
			triggerRevisionId: null,
			locale: 'en' as const
		});
		await queue.waitForIdle();
		await queue.stop();

		const plans = await db.select().from(proposalPlan).where(eq(proposalPlan.universeId, world.id));
		const savePlan = plans.find((p) => p.trigger === 'save');
		const auditPlan = plans.find((p) => p.trigger === 'audit');
		expect(savePlan, 'propagation should have produced a plan').toBeDefined();
		expect(auditPlan, 'audit should have produced a plan').toBeDefined();

		const saveProposals = await db.select().from(proposal).where(eq(proposal.planId, savePlan!.id));
		expect(saveProposals.length).toBeGreaterThanOrEqual(1);
		for (const p of saveProposals) {
			expect(p.outcome).toBe('pending');
			expect(p.kind).toBe('update');
		}

		const auditProposals = await db
			.select()
			.from(proposal)
			.where(eq(proposal.planId, auditPlan!.id));
		expect(auditProposals).toHaveLength(1);
		expect(auditProposals[0]?.outcome).toBe('pending');
		expect(auditProposals[0]?.kind).toBe('flag');

		// Guardrail 1: propose, never apply. The edited entity's own body is exactly what
		// the human wrote (not further mutated by either engine), the candidate's body is
		// untouched, and the only revision on the edited entity is the human one.
		const [freshCairnmouth] = await db.select().from(entity).where(eq(entity.id, cairnmouth.id));
		expect(freshCairnmouth?.body).toBe(newBody);
		const [freshAldric] = await db.select().from(entity).where(eq(entity.id, aldric.id));
		expect(freshAldric?.body).toBe(aldricBody);

		const revisions = await db.select().from(revision).where(eq(revision.entityId, cairnmouth.id));
		expect(revisions).toHaveLength(1);
		expect(revisions[0]?.authorKind).toBe('human');
	});

	it('reads the saved entry into claims when the job comes from a human save (LOR-1299)', async () => {
		const { owner, world } = await fixture();
		const [watch] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.faction,
				name: 'The Valdoria Watch',
				slug: unique('watch')
			})
			.returning();
		const [aldric] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric Vane',
				slug: unique('aldric'),
				body: 'He joined the Valdoria Watch.'
			})
			.returning();
		if (!watch || !aldric) throw new Error('entity insert returned no row');
		const [saved] = await db
			.insert(revision)
			.values({
				universeId: world.id,
				entityId: aldric.id,
				authorKind: 'human',
				authorUserId: owner.id,
				name: aldric.name,
				body: aldric.body
			})
			.returning();
		const reader = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: async (options) => {
				const reading = JSON.stringify(options.prompt).includes('The sentences to read:');
				const object = reading
					? {
							claims: [
								{
									sentence: 1,
									quote: 'joined the Valdoria Watch',
									subject: '@self',
									predicate: 'member_of',
									object: 'the Valdoria Watch'
								}
							],
							names: []
						}
					: {
							summary: 'Nothing else.',
							affected: [],
							first: '',
							second: '',
							disagree: false,
							topic: ''
						};
				return {
					content: [{ type: 'text', text: JSON.stringify(object) }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: usage(80, 40),
					warnings: []
				};
			}
		}) as unknown as LanguageModel;

		const queue = testQueue({}, reader);
		queue.schedule({
			universeId: world.id,
			entityId: aldric.id,
			entityName: aldric.name,
			userId: owner.id,
			oldBody: '',
			newBody: aldric.body,
			triggerRevisionId: saved!.id,
			locale: 'en'
		});
		await queue.waitForIdle();
		await queue.stop();

		const job = (await queue.recentJobs()).find((j) => j.entityId === aldric.id);
		expect(job?.reading).toMatchObject({ status: 'applied', added: 1 });
		const read = await db.select().from(claim).where(eq(claim.universeId, world.id));
		expect(read).toMatchObject([
			{
				subjectEntityId: aldric.id,
				objectEntityId: watch.id,
				sourceKind: 'reading',
				sourceRevisionId: saved!.id,
				spanStart: 0,
				spanEnd: aldric.body.length
			}
		]);

		// The index-only schedule an accept makes reads again when it names a saved revision.
		const again = testQueue({}, reader);
		again.scheduleIndexOnly({
			universeId: world.id,
			entityId: aldric.id,
			entityName: aldric.name,
			userId: owner.id,
			locale: 'en',
			readRevisionId: saved!.id
		});
		await again.waitForIdle();
		await again.stop();
		const second = (await again.recentJobs()).filter((j) => j.entityId === aldric.id).at(-1);
		expect(second?.reading).toMatchObject({ status: 'applied', added: 0 });
		expect(second?.propagation.status).toBe('no-change');
	});

	it('has the entry that named a draft read again when the draft is accepted (LOR-1299)', async () => {
		const { owner, world } = await fixture();
		const [source] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Iselde Wrenn',
				slug: unique('iselde'),
				body: 'She appointed Bryn Oswald.'
			})
			.returning();
		const [saved] = await db
			.insert(revision)
			.values({
				universeId: world.id,
				entityId: source!.id,
				authorKind: 'human',
				authorUserId: owner.id,
				name: source!.name,
				body: source!.body
			})
			.returning();
		const [draft] = await db
			.insert(proposal)
			.values({
				universeId: world.id,
				trigger: 'save',
				kind: 'draft_entity',
				patch: {
					type: 'character',
					name: 'Bryn Oswald',
					slug: unique('bryn'),
					aliases: [],
					body: source!.body
				},
				rationale: 'r',
				evidence: [
					{
						kind: 'entry_quote',
						entityId: source!.id,
						entityName: source!.name,
						quote: source!.body
					}
				]
			})
			.returning();
		const accepted = await acceptProposal(db, { proposalId: draft!.id, decidedBy: owner.id });

		const scheduled: { entityId: string; readRevisionId?: string }[] = [];
		await scheduleIndexAfterAccept(db, accepted, { userId: owner.id, locale: 'en' }, (input) =>
			scheduled.push(input)
		);
		expect(scheduled.map((job) => [job.entityId === source!.id, job.readRevisionId])).toEqual([
			[false, undefined],
			[true, saved!.id]
		]);
	});

	it('does not run either engine, and spends nothing, when a universe has generation switched off (guardrail 4)', async () => {
		const { owner, world } = await fixture({ aiEnabled: false });
		const [edited] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Off Switch Test',
				slug: unique('off-switch'),
				aliases: [],
				body: 'Old body.'
			})
			.returning();
		if (!edited) throw new Error('entity insert returned no row');

		const queue = testQueue();
		queue.schedule({
			universeId: world.id,
			entityId: edited.id,
			entityName: edited.name,
			userId: owner.id,
			oldBody: edited.body,
			newBody: 'New body that would otherwise touch other entries.',
			triggerRevisionId: null,
			locale: 'en' as const
		});
		await queue.waitForIdle();
		await queue.stop();

		const plans = await db.select().from(proposalPlan).where(eq(proposalPlan.universeId, world.id));
		expect(plans).toHaveLength(0);

		const calls = await db.select().from(modelCall).where(eq(modelCall.universeId, world.id));
		expect(calls, 'no model call means no spend, checked before either engine runs').toHaveLength(
			0
		);

		// `recentJobs()` reads the same shared `canon_save_job` table every instance and
		// every other test in this file writes to (that sharing is the point of issue #115:
		// durable history is visible fleet-wide, not private to whichever instance happened
		// to schedule it) - filtered to this test's own entity rather than asserting on the
		// whole table's length.
		const jobs = await queue.recentJobs();
		const job = jobs.find((j) => j.entityId === edited.id);
		expect(job?.propagation.status).toBe('ai-disabled');
		expect(job?.audit.status).toBe('ai-disabled');
	});

	it('an accepted AI proposal never schedules a new canon-save job (recursion guard)', async () => {
		const { owner, world } = await fixture();
		const [target] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Recursion Target',
				slug: unique('recursion-target'),
				aliases: [],
				body: 'Original body.'
			})
			.returning();
		if (!target) throw new Error('entity insert returned no row');

		const { proposals } = await createProposalPlan(db, {
			universeId: world.id,
			trigger: 'save',
			summary: 'test plan',
			candidateCap: 10,
			estimatedCredits: 1,
			candidates: [
				{ kind: 'update', targetEntityId: target.id, rationale: 'because', evidence: [], rank: 0 }
			]
		});
		const undiffed = proposals[0];
		if (!undiffed) throw new Error('createProposalPlan wrote no candidate');
		const withDiff = await recordProposalDiff(db, {
			proposalId: undiffed.id,
			patch: { summary: 'AI drafted this.', before: target.body, after: 'AI-drafted body.' },
			provider: 'test',
			modelId: 'test-premium',
			credits: 1
		});

		const queue = testQueue();
		queue.schedule({
			universeId: world.id,
			entityId: target.id,
			entityName: target.name,
			userId: owner.id,
			oldBody: 'irrelevant before',
			newBody: 'irrelevant after, just to trigger a run',
			triggerRevisionId: null,
			locale: 'en' as const
		});
		await queue.waitForIdle();
		expect((await queue.recentJobs()).filter((j) => j.entityId === target.id)).toHaveLength(1);

		await acceptProposal(db, { proposalId: withDiff.id, decidedBy: owner.id });
		// Nothing schedules from an accept, so there is nothing new to wait for - a short,
		// fixed pause is what proves the absence instead (waitForIdle would trivially
		// return immediately with an empty tracked set either way).
		await delay(100);
		await queue.stop();

		// The accept wrote a revision through `acceptProposal` (`@canonry/db`), a function
		// this queue never calls and no route wires to it - so it never schedules a second
		// job on this queue.
		expect((await queue.recentJobs()).filter((j) => j.entityId === target.id)).toHaveLength(1);

		const revisions = await db
			.select()
			.from(revision)
			.where(eq(revision.entityId, target.id))
			.orderBy(desc(revision.createdAt));
		expect(revisions[0]?.authorKind).toBe('ai_accepted');
	});

	it('coalesces five schedule() calls inside the debounce window into one run spanning the whole burst', async () => {
		const { owner, world } = await fixture();
		const [edited] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Burst Target',
				slug: unique('burst'),
				aliases: [],
				body: 'body 0'
			})
			.returning();
		if (!edited) throw new Error('entity insert returned no row');

		const queue = testQueue();
		for (let i = 1; i <= 5; i++) {
			queue.schedule({
				universeId: world.id,
				entityId: edited.id,
				entityName: edited.name,
				userId: owner.id,
				oldBody: `body ${i - 1}`,
				newBody: `body ${i}`,
				triggerRevisionId: null,
				locale: 'en' as const
			});
			await delay(15);
		}
		await queue.waitForIdle();
		await queue.stop();

		// One row for the whole burst - issue #115's "five saves, one run", now enforced by
		// the partial unique index rather than a JS Map, spanning "before the first" to
		// "after the last" rather than each intermediate save.
		const rows = await db
			.select()
			.from(canonSaveJob)
			.where(and(eq(canonSaveJob.universeId, world.id), eq(canonSaveJob.entityId, edited.id)));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.status).toBe('done');
		expect(rows[0]?.oldBody).toBe('body 0');
		expect(rows[0]?.newBody).toBe('body 5');
	});

	it('never starts a second run for a key while one is in flight - saves during a run collapse into exactly one follow-up', async () => {
		const { owner, world } = await fixture();
		// A companion entity mentioned by alias in the edit, mirroring the guardrail-1
		// fixture: propagation only calls the model at all once `buildCandidatePool` finds a
		// candidate (`writePlanRationale` short-circuits without any model call for zero
		// candidates - packages/copilot/src/ranking.ts) - a single-entity universe would
		// never exercise `combinedCheapModel`'s injected delay below.
		const [companion] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric Vane',
				slug: unique('aldric'),
				aliases: [{ text: 'Captain Vane', language: 'en' }],
				body: 'Keeps the watch these days.'
			})
			.returning();
		if (!companion) throw new Error('entity insert returned no row');

		const [edited] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'Follow-up Target',
				slug: unique('followup'),
				aliases: [],
				body: 'A quiet harbor town.'
			})
			.returning();
		if (!edited) throw new Error('entity insert returned no row');

		// A slow model is what makes the first run's `claimed` window observable in real
		// time, instead of racing a schedule() call against however fast the mock happens
		// to resolve.
		const queue = testQueue({}, combinedCheapModel(250));
		queue.schedule({
			universeId: world.id,
			entityId: edited.id,
			entityName: edited.name,
			userId: owner.id,
			oldBody: 'A quiet harbor town.',
			newBody: 'A quiet harbor town. Captain Vane leads the watch here now.',
			triggerRevisionId: null,
			locale: 'en' as const
		});

		await waitForEntityRow(db, world.id, edited.id, (r) => r.status === 'claimed');

		queue.schedule({
			universeId: world.id,
			entityId: edited.id,
			entityName: edited.name,
			userId: owner.id,
			oldBody: 'A quiet harbor town. Captain Vane leads the watch here now.',
			newBody:
				'A quiet harbor town. Captain Vane leads the watch here now, as he has since the thaw.',
			triggerRevisionId: null,
			locale: 'en' as const
		});

		await queue.waitForIdle();
		await queue.stop();

		const rows = await db
			.select()
			.from(canonSaveJob)
			.where(and(eq(canonSaveJob.universeId, world.id), eq(canonSaveJob.entityId, edited.id)))
			.orderBy(canonSaveJob.createdAt);
		// Exactly one follow-up: the run in flight when the second save landed, plus one
		// more - never a third, however many schedule() calls happened while the first was
		// still running (there was only one here, but the mechanism is the same one the
		// deleted in-memory test proved with several).
		expect(rows).toHaveLength(2);
		expect(rows[0]?.status).toBe('done');
		expect(rows[0]?.oldBody).toBe('A quiet harbor town.');
		expect(rows[0]?.newBody).toBe('A quiet harbor town. Captain Vane leads the watch here now.');
		expect(rows[1]?.status).toBe('done');
		expect(rows[1]?.oldBody).toBe('A quiet harbor town. Captain Vane leads the watch here now.');
		expect(rows[1]?.newBody).toBe(
			'A quiet harbor town. Captain Vane leads the watch here now, as he has since the thaw.'
		);
	});

	it('coalesces across two independent queue instances - the multi-process case an in-memory queue cannot do', async () => {
		const { owner, world } = await fixture();
		const [edited] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Cross-Instance Target',
				slug: unique('cross-instance'),
				aliases: [],
				body: 'A'
			})
			.returning();
		if (!edited) throw new Error('entity insert returned no row');

		// Two fully independent `CanonSaveJobQueue`s, each with its own poller and its own
		// mock model - standing in for two web replicas behind a proxy, sharing nothing but
		// the database. Only one of the two ever claims the row, so only one of the two
		// mocks is ever actually called.
		const instanceA = testQueue();
		const instanceB = testQueue();

		instanceA.schedule({
			universeId: world.id,
			entityId: edited.id,
			entityName: edited.name,
			userId: owner.id,
			oldBody: 'A',
			newBody: 'B',
			triggerRevisionId: null,
			locale: 'en' as const
		});
		await delay(15);
		instanceB.schedule({
			universeId: world.id,
			entityId: edited.id,
			entityName: edited.name,
			userId: owner.id,
			oldBody: 'B',
			newBody: 'C',
			triggerRevisionId: null,
			locale: 'en' as const
		});

		await instanceA.waitForIdle();
		await instanceB.waitForIdle();
		await instanceA.stop();
		await instanceB.stop();

		const rows = await db
			.select()
			.from(canonSaveJob)
			.where(and(eq(canonSaveJob.universeId, world.id), eq(canonSaveJob.entityId, edited.id)));
		expect(rows, 'two instances scheduling the same key produced one run, not two').toHaveLength(1);
		expect(rows[0]?.status).toBe('done');
		expect(rows[0]?.oldBody).toBe('A');
		expect(rows[0]?.newBody).toBe('C');

		const plans = await db
			.select()
			.from(proposalPlan)
			.where(and(eq(proposalPlan.universeId, world.id), eq(proposalPlan.trigger, 'save')));
		expect(plans).toHaveLength(1);
	});

	it("reclaims a crashed worker's job after its lease expires, and a second worker finishes it", async () => {
		const { owner, world } = await fixture();
		const [edited] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Reclaim Target',
				slug: unique('reclaim'),
				aliases: [],
				body: 'irrelevant'
			})
			.returning();
		if (!edited) throw new Error('entity insert returned no row');

		// Simulates a worker that claimed this job and then crashed before ever calling
		// `completeCanonSaveJob` - not reachable through `schedule()`, since a real run
		// always settles one way or another. `leaseExpiresAt` already in the past is what
		// makes it immediately reclaimable.
		const [stuck] = await db
			.insert(canonSaveJob)
			.values({
				universeId: world.id,
				entityId: edited.id,
				entityName: edited.name,
				userId: owner.id,
				oldBody: 'reclaim old',
				newBody: 'reclaim new',
				triggerRevisionId: null,
				locale: 'en' as const,
				runAfter: new Date(Date.now() - 2000),
				status: 'claimed',
				leaseHolder: 'dead-worker-simulated',
				leaseExpiresAt: new Date(Date.now() - 500),
				attemptCount: 1,
				startedAt: new Date(Date.now() - 2000)
			})
			.returning();
		if (!stuck) throw new Error('canon_save_job insert returned no row');
		expect(stuck.status).toBe('claimed');
		expect(stuck.leaseHolder).toBe('dead-worker-simulated');

		const queue = testQueue({ leaseMs: 60_000, maxAttempts: 5 });
		const done = await waitForRow(db, stuck.id, (r) => r.status === 'done');
		await queue.stop();

		expect(done.attemptCount).toBe(2);
		expect(done.leaseHolder).not.toBe('dead-worker-simulated');
		expect(done.propagationOutcome).not.toBeNull();
		expect(done.auditOutcome).not.toBeNull();

		const rows = await db.select().from(canonSaveJob).where(eq(canonSaveJob.id, stuck.id));
		expect(rows, 'reclaiming never duplicates the row').toHaveLength(1);
	});

	/** An entry another one names, so that a save of it plans and audits something. */
	async function namedEntry(universeId: string) {
		const name = unique('Lease Target');
		const [edited, other] = await db
			.insert(entity)
			.values(
				[
					{ name, body: 'A' },
					{ name: unique('Mentioner'), body: `${name} keeps the watch.` }
				].map((entry) => ({
					...entry,
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					slug: unique('lease'),
					aliases: []
				}))
			)
			.returning();
		if (!edited || !other) throw new Error('entity insert returned no row');
		return edited;
	}

	it('keeps the lease of a run that takes longer than it, so nobody plans it twice (LOR-1318)', async () => {
		const { owner, world } = await fixture();
		const edited = await namedEntry(world.id);
		const slow = combinedCheapModel(900);
		const first = testQueue({ leaseMs: 300 }, slow);
		const second = testQueue({ leaseMs: 300 }, slow);

		first.schedule({
			universeId: world.id,
			entityId: edited.id,
			entityName: edited.name,
			userId: owner.id,
			oldBody: 'A',
			newBody: 'The second freeze came.',
			triggerRevisionId: null,
			locale: 'en' as const
		});
		await first.waitForIdle(15_000);
		await first.stop();
		await second.stop();

		const rows = await db.select().from(canonSaveJob).where(eq(canonSaveJob.entityId, edited.id));
		expect(rows.map((row) => [row.status, row.attemptCount])).toEqual([['done', 1]]);
	}, 30_000);

	it('takes what a crashed run had recorded instead of planning and charging again (LOR-1318)', async () => {
		const { owner, world } = await fixture();
		const edited = await namedEntry(world.id);
		const recorded = { status: 'ok' as const, planId: randomUUID() };
		const [stuck] = await db
			.insert(canonSaveJob)
			.values({
				universeId: world.id,
				entityId: edited.id,
				entityName: edited.name,
				userId: owner.id,
				oldBody: 'A',
				newBody: 'The second freeze came.',
				triggerRevisionId: null,
				locale: 'en' as const,
				runAfter: new Date(Date.now() - 2000),
				status: 'claimed',
				leaseHolder: 'dead-worker-after-planning',
				leaseExpiresAt: new Date(Date.now() - 500),
				attemptCount: 1,
				startedAt: new Date(Date.now() - 2000),
				propagationOutcome: recorded
			})
			.returning();

		const queue = testQueue({ leaseMs: 60_000 });
		const done = await waitForRow(db, stuck!.id, (r) => r.status === 'done', 10_000);
		await queue.stop();

		expect(done.propagationOutcome).toEqual(recorded);
		expect(done.auditOutcome).not.toBeNull();
		const plans = await db
			.select({ id: proposalPlan.id })
			.from(proposalPlan)
			.where(and(eq(proposalPlan.universeId, world.id), eq(proposalPlan.trigger, 'save')));
		expect(plans).toEqual([]);
	}, 20_000);

	it('dead-letters a job as failed once its attempt cap is exhausted, instead of reclaiming it forever', async () => {
		const { owner, world } = await fixture();
		const [edited] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Attempt Cap Target',
				slug: unique('attempt-cap'),
				aliases: [],
				body: 'irrelevant'
			})
			.returning();
		if (!edited) throw new Error('entity insert returned no row');

		const [exhausted] = await db
			.insert(canonSaveJob)
			.values({
				universeId: world.id,
				entityId: edited.id,
				entityName: edited.name,
				userId: owner.id,
				oldBody: 'cap old',
				newBody: 'cap new',
				triggerRevisionId: null,
				locale: 'en' as const,
				runAfter: new Date(Date.now() - 2000),
				status: 'claimed',
				leaseHolder: 'dead-worker-again',
				leaseExpiresAt: new Date(Date.now() - 500),
				attemptCount: 2,
				startedAt: new Date(Date.now() - 2000)
			})
			.returning();
		if (!exhausted) throw new Error('canon_save_job insert returned no row');

		const queue = testQueue({ leaseMs: 60_000, maxAttempts: 2 });
		const failed = await waitForRow(db, exhausted.id, (r) => r.status === 'failed');
		await queue.stop();

		// Dead-lettered, not reclaimed: attempt_count and lease_holder are exactly what they
		// were before this poll, proving the cap stopped it from ever being claimed again.
		expect(failed.attemptCount).toBe(2);
		expect(failed.leaseHolder).toBe('dead-worker-again');
		expect(failed.lastError).toBeTruthy();
		expect(failed.lastError).toContain('2 attempt');

		// Written down where a human can find it: the failure surfaces through the same
		// introspection a completed job does.
		const recent = await queue.recentJobs();
		const record = recent.find((r) => r.entityId === edited.id);
		expect(record?.propagation.status).toBe('error');
		expect(record?.audit.status).toBe('error');
	});

	it('indexes the saved entity through the worker (issue #164): retrievable chunks, and a re-save replaces rather than duplicates them', async () => {
		const { owner, world } = await fixture();
		const embeddingModel = await resolveModel(db, 'embedding');
		const dims = embeddingDimensionsFor(embeddingModel.provider, embeddingModel.modelId);
		const modelKey = embeddingModelKey(embeddingModel);
		const queue = testQueue({
			embeddingModelFactory: fakeEmbeddingModelFactory()
		});

		try {
			const [saved] = await db
				.insert(entity)
				.values({
					universeId: world.id,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name: 'The Gilded Rat',
					slug: unique('gilded-rat'),
					aliases: [],
					body: ''
				})
				.returning();
			if (!saved) throw new Error('entity insert returned no row');

			const firstBody =
				'The Gilded Rat is a smugglers tavern in the harbour district, run by Old Maren.';
			// The entity's own row moves first, then the job is scheduled - the order
			// the entry page's save action follows, and since issue #703 the order the index
			// engine depends on: it embeds what the entity currently says, not what the row that
			// scheduled it remembers.
			await db.update(entity).set({ body: firstBody }).where(eq(entity.id, saved.id));
			queue.schedule({
				universeId: world.id,
				entityId: saved.id,
				entityName: saved.name,
				userId: owner.id,
				oldBody: '',
				newBody: firstBody,
				triggerRevisionId: null,
				locale: 'en'
			});

			const firstRow = await waitForEntityRow(
				db,
				world.id,
				saved.id,
				(row) => row.status === 'done' && row.newBody === firstBody
			);
			// `index_outcome` is jsonb, so drizzle gives it back as `unknown`; the engine that
			// wrote it is the only writer, so the row's own union is the shape rather than a
			// fabricated one, asserted once into a named const.
			const firstOutcome = firstRow.indexOutcome as IndexOutcome;
			if (firstOutcome.status !== 'ok') throw new Error(`indexed ${firstOutcome.status}`);
			expect(firstOutcome.chunkCount).toBeGreaterThan(0);
			expect(firstOutcome.entityPointWritten).toBe(true);

			const findsMaren = 'smugglers tavern harbour district Old Maren';
			const marenHits = await retrieveForUniverse({
				db,
				embeddingModel: modelKey,
				universeId: world.id,
				queryVector: fakeEmbedVector(findsMaren, dims),
				queryText: findsMaren,
				topK: 10,
				threshold: -1
			});
			expect(marenHits.some((h) => h.payload.text.includes('Old Maren'))).toBe(true);

			// Re-save with a different body: the stale chunk has to be replaced, not
			// accumulated alongside the new one.
			const secondBody = 'The Gilded Rat burned down last winter; only the sign remains.';
			await db.update(entity).set({ body: secondBody }).where(eq(entity.id, saved.id));
			queue.schedule({
				universeId: world.id,
				entityId: saved.id,
				entityName: saved.name,
				userId: owner.id,
				oldBody: firstBody,
				newBody: secondBody,
				triggerRevisionId: null,
				locale: 'en'
			});
			const secondRow = await waitForEntityRow(
				db,
				world.id,
				saved.id,
				(row) => row.status === 'done' && row.newBody === secondBody
			);
			const secondOutcome = secondRow.indexOutcome as IndexOutcome;
			if (secondOutcome.status !== 'ok') throw new Error(`re-indexed ${secondOutcome.status}`);

			const afterResave = await retrieveForUniverse({
				db,
				embeddingModel: modelKey,
				universeId: world.id,
				queryVector: fakeEmbedVector(findsMaren, dims),
				queryText: findsMaren,
				topK: 10,
				threshold: -1
			});
			expect(afterResave.every((h) => !h.payload.text.includes('Old Maren'))).toBe(true);

			const findsRuin = 'burned down winter sign remains';
			const allForEntity = await retrieveForUniverse({
				db,
				embeddingModel: modelKey,
				universeId: world.id,
				queryVector: fakeEmbedVector(findsRuin, dims),
				queryText: findsRuin,
				topK: 50,
				threshold: -1
			});
			const pointsForEntity = allForEntity.filter((h) => h.payload.url.endsWith(saved.id));
			expect(
				pointsForEntity,
				'no duplicate points left behind by the first save, plus the one entity point'
			).toHaveLength(secondOutcome.chunkCount + 1);
			expect(pointsForEntity.filter((h) => h.payload.pointKind === 'entity')).toHaveLength(1);
		} finally {
			await queue.stop();
		}
	});

	it('leaves no point behind for an entry deleted while it was being indexed (LOR-1319)', async () => {
		const { owner, world } = await fixture();
		const [saved] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Drowned Ferry',
				slug: unique('drowned-ferry'),
				aliases: [],
				body: 'The Drowned Ferry is where the river took the last bridge.'
			})
			.returning();
		if (!saved) throw new Error('entity insert returned no row');
		let embedded = 0;
		const queue = testQueue({
			embeddingModelFactory: (resolved) => {
				const dims = embeddingDimensionsFor(resolved.provider, resolved.modelId);
				return new MockEmbeddingModelV4({
					doEmbed: async (options) => {
						// The deletion lands between the read of the entry and the write of its points.
						await db.delete(entity).where(eq(entity.id, saved.id));
						embedded += 1;
						return {
							embeddings: options.values.map((text) => fakeEmbedVector(text, dims)),
							usage: { tokens: 1 },
							warnings: []
						};
					}
				}) as unknown as EmbeddingModel;
			}
		});

		try {
			queue.scheduleIndexOnly({
				universeId: world.id,
				entityId: saved.id,
				entityName: saved.name,
				userId: owner.id,
				locale: 'en'
			});
			await vi.waitFor(() => expect(embedded).toBeGreaterThan(0), { timeout: 5000 });
			// The job's own row went with the entry, so only stopping waits for the work in flight.
			await queue.stop();

			expect(await db.select().from(lorePoint).where(eq(lorePoint.universeId, world.id))).toEqual(
				[]
			);
		} finally {
			await queue.stop();
		}
	});

	it('an index-only schedule indexes a bodyless entry and runs neither other engine (issue #703)', async () => {
		const { owner, world } = await fixture();
		const embeddingModel = await resolveModel(db, 'embedding');
		const dims = embeddingDimensionsFor(embeddingModel.provider, embeddingModel.modelId);
		const modelKey = embeddingModelKey(embeddingModel);
		const queue = testQueue({
			embeddingModelFactory: fakeEmbeddingModelFactory()
		});

		try {
			// The state the entity-level point exists for, and the one an import accept and the
			// entries list's "New entry" both produce: a name, its aliases, a type, no prose.
			const [created] = await db
				.insert(entity)
				.values({
					universeId: world.id,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name: 'Il Ratto Dorato',
					slug: unique('ratto-dorato'),
					aliases: [{ text: 'the Gilded Rat', language: 'en' }],
					body: ''
				})
				.returning();
			if (!created) throw new Error('entity insert returned no row');

			queue.scheduleIndexOnly({
				universeId: world.id,
				entityId: created.id,
				entityName: created.name,
				userId: owner.id,
				locale: 'en'
			});

			const row = await waitForEntityRow(
				db,
				world.id,
				created.id,
				(r) => r.status === 'done' && r.entityId === created.id
			);
			const index = row.indexOutcome as IndexOutcome;
			if (index.status !== 'ok') throw new Error(`indexed ${index.status}`);
			expect(index.chunkCount, 'no prose to chunk').toBe(0);
			expect(index.entityPointWritten).toBe(true);

			// The recursion guard, restated for the surface that replaced it: an index-only row
			// carries no diff, so both other engines answer `no-change` without a model call, and
			// neither a plan nor a spend exists for this universe afterwards.
			const propagation = row.propagationOutcome as EngineOutcome;
			const audit = row.auditOutcome as EngineOutcome;
			expect(propagation.status).toBe('no-change');
			expect(audit.status).toBe('no-change');
			expect(
				await db.select().from(proposalPlan).where(eq(proposalPlan.universeId, world.id))
			).toHaveLength(0);
			// One `model_call` row and one only, the index engine's own embedding: agent
			// 'indexing', which is reading infrastructure charged at zero credits, never
			// generation. Anything from propagation or audit would be a different agent, and
			// there is none.
			const calls = await db.select().from(modelCall).where(eq(modelCall.universeId, world.id));
			expect(calls.every((call) => call.agent === 'indexing')).toBe(true);
			expect(calls.every((call) => call.credits === 0)).toBe(true);

			// And the point of all of it: an entry with no body is now retrievable, by the alias
			// as well as by the name. Nothing about this entity was in the collection before.
			const query = 'the Gilded Rat';
			const hits = await retrieveForUniverse({
				db,
				embeddingModel: modelKey,
				universeId: world.id,
				queryVector: fakeEmbedVector(query, dims),
				queryText: query,
				topK: 10,
				threshold: -1
			});
			const hit = hits.find((h) => h.payload.url.endsWith(created.id));
			expect(hit, 'a named, unwritten entry is citable').toBeDefined();
			expect(hit?.payload.pointKind).toBe('entity');
			expect(hit?.payload.entityType).toBe('place');
			expect(hit?.payload.text).toContain('the Gilded Rat');
		} finally {
			await queue.stop();
		}
	});

	it('an index-only schedule never clobbers a pending human save\u2019s diff (issue #703)', async () => {
		const { owner, world } = await fixture();
		const [edited] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Merged Burst',
				slug: unique('merged-burst'),
				aliases: [],
				body: 'Old body.'
			})
			.returning();
		if (!edited) throw new Error('entity insert returned no row');

		// A GM saving an entry and an accept landing on the same entity inside one debounce
		// window merge into one row (the partial unique index on (universe, entity) while
		// pending). The human save's diff has to survive that merge, or its propagation is
		// silently dropped - which is the one thing this table exists to deliver.
		const queue = testQueue();
		try {
			queue.schedule({
				universeId: world.id,
				entityId: edited.id,
				entityName: edited.name,
				userId: owner.id,
				oldBody: 'Old body.',
				newBody: 'New body, materially different.',
				triggerRevisionId: null,
				locale: 'en'
			});
			queue.scheduleIndexOnly({
				universeId: world.id,
				entityId: edited.id,
				entityName: edited.name,
				userId: owner.id,
				locale: 'en'
			});

			const row = await waitForEntityRow(
				db,
				world.id,
				edited.id,
				(r) => r.status === 'claimed' || r.status === 'done'
			);
			expect(row.oldBody).toBe('Old body.');
			expect(row.newBody).toBe('New body, materially different.');
		} finally {
			await queue.stop();
		}
	});

	it('records a universe with no embedding model as no-embedding-model rather than silence (issue #703)', async () => {
		const { owner, world } = await fixture();
		const [created] = await db
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'Unindexable Hold',
				slug: unique('unindexable-hold'),
				aliases: [],
				body: 'A keep nobody can find, for want of an embedding row.'
			})
			.returning();
		if (!created) throw new Error('entity insert returned no row');

		// `resolveModel` is process-wide and caches for 30 seconds, so reaching the state a
		// fresh deployment is in takes both halves: deactivate the row migration 0025 seeds,
		// and clear that cache, or the engine answers from a resolution taken before this test
		// ran. Restored in the `finally` below, and safe to do here because this file holds the
		// `model_config` advisory lock for its whole run (see `beforeAll`). That sentence used to
		// read "safe because no other test file in `apps/web` resolves the `embedding` purpose",
		// and it was false: `relation-label-embedder.test.ts` resolves it through
		// `startImportRun`, and this window is what made two of its assertions fail in a real
		// run. The remedy the old comment named is the one now in place.
		const active = await db
			.update(modelConfig)
			.set({ active: false })
			.where(and(eq(modelConfig.purpose, 'embedding'), eq(modelConfig.active, true)))
			.returning({ id: modelConfig.id });
		clearModelCache();
		const queue = testQueue();
		try {
			queue.scheduleIndexOnly({
				universeId: world.id,
				entityId: created.id,
				entityName: created.name,
				userId: owner.id,
				locale: 'en'
			});
			const row = await waitForEntityRow(db, world.id, created.id, (r) => r.status === 'done');
			// The whole point: not `no-change`, which is what this used to say and what made a
			// quietly empty index indistinguishable from a save that changed nothing.
			const outcome = row.indexOutcome as IndexOutcome;
			expect(outcome.status).toBe('no-embedding-model');
			expect(
				await entitiesSkippedForNoEmbeddingModel(db, world.id, created.id),
				'the count that goes on the log line, so one line says how much of the universe is missing'
			).toBe(1);
		} finally {
			await queue.stop();
			for (const row of active) {
				await db.update(modelConfig).set({ active: true }).where(eq(modelConfig.id, row.id));
			}
			clearModelCache();
		}
	});

	/**
	 * Issue #709. #703 made the skip visible and named the fact that nothing came back for it;
	 * these are the tests that it now does.
	 *
	 * `withoutEmbeddingModel` is the same manoeuvre the test above makes, factored out because
	 * every test here needs the "before" arm to be a universe that genuinely has no embedding
	 * model. Note the ordering it has to get right: the row goes back to active *and* the cache
	 * is cleared before anything asserts on the catch-up, because "the row appeared" is the
	 * trigger condition and a stale cache would make the sweep answer from a resolution taken
	 * while it was still missing.
	 */
	async function withoutEmbeddingModel<T>(body: () => Promise<T>): Promise<T> {
		const active = await db
			.update(modelConfig)
			.set({ active: false })
			.where(and(eq(modelConfig.purpose, 'embedding'), eq(modelConfig.active, true)))
			.returning({ id: modelConfig.id });
		clearModelCache();
		try {
			return await body();
		} finally {
			for (const row of active) {
				await db.update(modelConfig).set({ active: true }).where(eq(modelConfig.id, row.id));
			}
			clearModelCache();
		}
	}

	/**
	 * The other half of #773's fixture: a real swap of the active `embedding` row, through the
	 * product's own writer rather than by hand, so what this exercises is what `/admin/models`'
	 * text panel does when an admin points the `embedding` purpose at a different model.
	 *
	 * **The restore puts `model_config` back exactly as it was found**, rather than by a second
	 * `upsertTextModel`: the inserted row is deleted and the original reactivated with the
	 * `updated_at` it had, so no dead letter in this shared database reads as older than the
	 * active model.
	 *
	 * One transaction for the restore, and not two statements, because the gap between them is a
	 * state no reader of `model_config` should ever see: with the inserted row deleted and the
	 * original not yet reactivated there is no active `embedding` row at all, and a `resolveModel`
	 * landing in that window gets `ModelNotConfiguredError` and silently degrades. That is not
	 * hypothetical - it is the same shape as the flake this file's advisory lock exists for.
	 */
	async function withSwappedEmbeddingModel<T>(
		next: { provider: string; modelId: string },
		body: () => Promise<T>
	): Promise<T> {
		const [before] = await db
			.select()
			.from(modelConfig)
			.where(and(eq(modelConfig.purpose, 'embedding'), eq(modelConfig.active, true)));
		if (!before) throw new Error('no active embedding row to swap');
		const inserted = await upsertTextModel(db, {
			purpose: 'embedding',
			provider: next.provider,
			modelId: next.modelId,
			paramKeys: [],
			params: {}
		});
		clearModelCache();
		try {
			return await body();
		} finally {
			await db.transaction(async (tx) => {
				await tx.delete(modelConfig).where(eq(modelConfig.id, inserted.id));
				await tx
					.update(modelConfig)
					.set({ active: true, updatedAt: before.updatedAt })
					.where(eq(modelConfig.id, before.id));
			});
			clearModelCache();
		}
	}

	/** The entries of a world that have their name point under `model`. */
	async function indexedEntries(worldId: string, model: string): Promise<string[]> {
		const rows = await db
			.select({ entityId: lorePoint.entityId })
			.from(lorePoint)
			.where(
				and(
					eq(lorePoint.universeId, worldId),
					eq(lorePoint.embeddingModel, model),
					eq(lorePoint.pointKind, 'entity')
				)
			);
		return rows.map((row) => row.entityId!);
	}

	async function insertEntry(worldId: string, name: string, body = '') {
		const [row] = await db
			.insert(entity)
			.values({
				universeId: worldId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name,
				slug: unique('entry'),
				aliases: [],
				body
			})
			.returning();
		if (!row) throw new Error('entity insert returned no row');
		return row;
	}

	function backfillJobRowsFor(worldId: string) {
		return db
			.select()
			.from(canonSaveJob)
			.where(eq(canonSaveJob.universeId, worldId))
			.orderBy(canonSaveJob.runAfter);
	}

	/** This universe's newest backfill row, which the partial unique index makes the only live
	 * one. By universe rather than by id, for the #767 test: it reads the row from inside a pass
	 * that is still running, before the test body has had a chance to learn its id. */
	function newestBackfillFor(worldId: string) {
		return db
			.select()
			.from(universeIndexBackfill)
			.where(eq(universeIndexBackfill.universeId, worldId))
			.orderBy(desc(universeIndexBackfill.requestedAt))
			.then((rows) => rows[0]);
	}

	/** Whether this job's index engine actually put an entity-level point in the collection,
	 * which is the only thing that makes a later row for the same entry redundant rather than
	 * owed. `entityPointWritten` rather than `status === 'ok'` alone, because `indexEntity`
	 * reports `ok` with no point for a blank match text; null rather than an outcome at all is
	 * a row that never reached the engine (a dead letter), which wrote nothing either. */
	function wroteEntityPoint(row: CanonSaveJobRow): boolean {
		const outcome = row.indexOutcome as IndexOutcome | null;
		return outcome?.status === 'ok' && outcome.entityPointWritten;
	}

	/**
	 * How many times each entity was scheduled, counting a retry of a job that produced nothing
	 * as the schedule it retries. The assertion a count cannot make on its own: a
	 * double-schedule moves this map and moves no set, since `new Set(rows.map(r => r.entityId))`
	 * is blind to a duplicate by construction and `entities_scheduled` sees one only if you
	 * already know what the right number is. So the map stays the shape, and says which entries
	 * were scheduled as well as how many times (#737, #764).
	 *
	 * **The retry clause is issue #777, and it is the difference between asserting the invariant
	 * and asserting something stronger than it.** A plain count said an entry can only ever have
	 * one row. `backfill-store.ts`'s first restriction says the opposite: only the index counts,
	 * a row is an intention and a point is a fact, so an entry whose job completed *without*
	 * writing its point is still owed one and the next pass is right to schedule it again
	 * (#715). That happens for real: an embedding call that fails under load, recorded as
	 * `{"status":"error"}` on a `done` row. Measured
	 * with both counts scored on the same samples, 480 scenarios came back 7 failures of the
	 * plain count and 0 of this one, so every assertion in this file built on a plain count was
	 * failing on correct behaviour rather than catching anything.
	 *
	 * A row is therefore counted unless the previous row for the same entity finished without
	 * writing a point. A second row after one that *did* write its point is still counted, and
	 * still fails, because that is the redundant embedding call #737, #764, #770 and #775 each
	 * closed a window on. Ordered by `created_at` rather than by the caller's ordering, since
	 * "the previous row" is the only thing that makes the two tellable apart.
	 */
	function rowsPerEntityIgnoringRetries(rows: readonly CanonSaveJobRow[]): Map<string, number> {
		const counts = new Map<string, number>();
		const previousForEntity = new Map<string, CanonSaveJobRow>();
		const inOrder = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
		for (const row of inOrder) {
			const previous = previousForEntity.get(row.entityId);
			previousForEntity.set(row.entityId, row);
			if (previous && !wroteEntityPoint(previous)) continue;
			counts.set(row.entityId, (counts.get(row.entityId) ?? 0) + 1);
		}
		return counts;
	}

	it('enqueues no backfill while there is no embedding model, and one for the skipped universe once there is (issue #709)', async () => {
		const { owner, world } = await fixture();
		const created = await insertEntry(world.id, 'Unreachable Hold');
		const queue = testQueue({ backfillUniverseId: world.id });
		try {
			const skipped = await withoutEmbeddingModel(async () => {
				queue.scheduleIndexOnly({
					universeId: world.id,
					entityId: created.id,
					entityName: created.name,
					userId: owner.id,
					locale: 'en'
				});
				const row = await waitForEntityRow(db, world.id, created.id, (r) => r.status === 'done');
				expect((row.indexOutcome as IndexOutcome).status).toBe('no-embedding-model');

				// The trigger's own precondition, and the reason it is a separate assertion: with no
				// row configured the sweep does nothing at all, so it can never enqueue a catch-up
				// that could only be requeued until a model appears.
				expect(await queue.sweepIndexBackfills()).toEqual([]);
				expect(await queue.recentBackfills(world.id)).toEqual([]);
				return row;
			});
			expect(skipped.status).toBe('done');

			// The row is back. Nothing about this universe changed, nobody saved anything, and the
			// catch-up is owed anyway - which is the difference between this trigger and one that
			// hangs off the next save.
			const enqueued = await queue.sweepIndexBackfills();
			expect(enqueued).toContain(world.id);
			const [backfill] = await queue.recentBackfills(world.id);
			expect(backfill?.reason).toBe(MISSING_POINTS_REASON);

			// And it is enqueued exactly once: a second sweep before the first has finished must not
			// produce a second row, which is what the partial unique index is for.
			expect(await queue.sweepIndexBackfills()).not.toContain(world.id);
			expect(await queue.recentBackfills(world.id)).toHaveLength(1);
		} finally {
			await queue.stop();
		}
		// Longer than vitest's 5s default, and the only tests in this file that need it: each one
		// drives several real debounce windows, a real fan-out that then
		// has to drain through the worker. Real timers, on purpose, like everything else here.
	}, 45_000);

	it('enqueues a catch-up for a universe the active embedding model has just orphaned (issue #773)', async () => {
		// A change of model produces no skipped run at all: every save before it succeeded,
		// under a model the product no longer reads by. What says the world is owed a catch-up is
		// that no entry of it has a point under the new one.
		const { owner, world } = await fixture();
		const before = await resolveModel(db, 'embedding');
		const queues = [
			testQueue({
				backfillUniverseId: world.id,
				embeddingModelFactory: fakeEmbeddingModelFactory()
			})
		];
		const queue = queues[0]!;
		try {
			const entry = await insertEntry(
				world.id,
				'The Sunken Bell',
				'A bell that rings under the tide at Cairnmouth.'
			);
			queue.scheduleIndexOnly({
				universeId: world.id,
				entityId: entry.id,
				entityName: entry.name,
				userId: owner.id,
				locale: 'en'
			});
			const indexed = await waitForEntityRow(db, world.id, entry.id, (r) => r.status === 'done');
			expect((indexed.indexOutcome as IndexOutcome).status).toBe('ok');
			expect(await indexedEntries(world.id, embeddingModelKey(before))).toEqual([entry.id]);
			expect(await queue.sweepIndexBackfills()).not.toContain(world.id);
			await queue.stop();

			const jobsBefore = await backfillJobRowsFor(world.id);
			await withSwappedEmbeddingModel(
				// Whichever of the two is not the active row, so the swap is always real and always
				// a different vector width.
				[
					{ provider: 'alibaba', modelId: 'qwen3-embedding-0.6b' },
					{ provider: 'openai', modelId: 'text-embedding-3-small' }
				].find((row) => row.provider !== before.provider || row.modelId !== before.modelId)!,
				async () => {
					const after = embeddingModelKey(await resolveModel(db, 'embedding'));
					expect(await indexedEntries(world.id, after)).toEqual([]);

					expect(await queue.sweepIndexBackfills()).toContain(world.id);
					const owed = await newestBackfillFor(world.id);
					expect(owed?.reason).toBe(MISSING_POINTS_REASON);
					expect(owed?.status).toBe('pending');

					const drainer = testQueue({
						backfillUniverseId: world.id,
						embeddingModelFactory: fakeEmbeddingModelFactory()
					});
					queues.push(drainer);
					await drainer.waitForBackfillIdle(world.id, 30_000);

					const settled = await newestBackfillFor(world.id);
					expect(settled?.status).toBe('done');
					expect(settled?.entitiesMissing).toBe(0);
					const fannedOut = (await backfillJobRowsFor(world.id)).filter(
						(row) => !jobsBefore.some((old) => old.id === row.id)
					);
					expect(rowsPerEntityIgnoringRetries(fannedOut)).toEqual(new Map([[entry.id, 1]]));
					expect(await indexedEntries(world.id, after)).toEqual([entry.id]);
				}
			);
		} finally {
			for (const instance of queues) await instance.stop();
		}
	}, 60_000);

	it('owes a catch-up to a universe with an entry missing its point and no job for it', async () => {
		// The clauses of `enqueueMissingPointBackfills`, one world each.
		const model = embeddingModelKey(await resolveModel(db, 'embedding'));
		const owes = async (worldId: string) =>
			(await enqueueMissingPointBackfills(db, model, worldId)).includes(worldId);
		const job = (
			world: { id: string },
			entry: { id: string; name: string },
			userId: string,
			values: Partial<typeof canonSaveJob.$inferInsert> = {}
		) =>
			db.insert(canonSaveJob).values({
				universeId: world.id,
				entityId: entry.id,
				entityName: entry.name,
				userId,
				oldBody: '',
				newBody: '',
				locale: 'en',
				status: 'pending',
				runAfter: new Date(Date.now() + 3_600_000),
				...values
			});

		const { world: empty } = await fixture();
		expect(await owes(empty.id), 'no entry, nothing to index').toBe(false);

		const { owner, world: waiting } = await fixture();
		await job(waiting, await insertEntry(waiting.id, 'Waiting Hold'), owner.id);
		expect(await owes(waiting.id), 'its job is in flight').toBe(false);

		const { owner: reader, world: read } = await fixture();
		await job(read, await insertEntry(read.id, 'Read Hold'), reader.id, { readingOnly: true });
		expect(await owes(read.id), 'a reading job indexes nothing').toBe(true);

		const { world: missing } = await fixture();
		const entry = await insertEntry(missing.id, 'Missing Hold');
		const { world: elsewhere } = await fixture();
		expect(await enqueueMissingPointBackfills(db, model, elsewhere.id)).toEqual([]);
		expect(await owes(missing.id)).toBe(true);
		expect(await owes(missing.id), 'one live row per universe').toBe(false);

		// A dead letter is the cooldown's to retry (#761), until the model changes.
		await db
			.update(universeIndexBackfill)
			.set({ status: 'failed', finishedAt: new Date() })
			.where(eq(universeIndexBackfill.universeId, missing.id));
		expect(await owes(missing.id), 'given up').toBe(false);
		await db
			.update(universeIndexBackfill)
			.set({ requestedAt: new Date(0) })
			.where(eq(universeIndexBackfill.universeId, missing.id));
		expect(await owes(missing.id), 'given up before the active model was chosen').toBe(true);

		// A point under another model, or a chunk without the name point, is not the point.
		await db.delete(universeIndexBackfill).where(eq(universeIndexBackfill.universeId, missing.id));
		const { dataSourceId } = await resolveOwnCanon(
			db,
			missing.id,
			await resolveModel(db, 'embedding')
		);
		const point = (embeddingModel: string, pointKind: 'body' | 'entity') => ({
			id: randomUUID(),
			embeddingModel,
			universeId: missing.id,
			dataSourceId,
			entityId: entry.id,
			url: `canonry://entity/${entry.id}`,
			pointKind,
			text: entry.name,
			breadcrumb: entry.name,
			pageTitle: entry.name,
			pageUpdatedAt: new Date(),
			indexedAt: new Date(),
			sectionSummary: '',
			questions: [],
			excerptKeywords: [],
			embedding: [1]
		});
		await db.insert(lorePoint).values([point('other/model', 'entity'), point(model, 'body')]);
		expect(await owes(missing.id), 'no name point under this model').toBe(true);
		await db.delete(universeIndexBackfill).where(eq(universeIndexBackfill.universeId, missing.id));
		await db.insert(lorePoint).values(point(model, 'entity'));
		expect(await owes(missing.id), 'indexed').toBe(false);

		// Nothing polls here: the rows are settled so no later test's queue claims them.
		await db
			.update(universeIndexBackfill)
			.set({ status: 'done', finishedAt: new Date() })
			.where(eq(universeIndexBackfill.universeId, read.id));
	});

	it('a backfill schedules one index job per unindexed entry, staggered, and none for an entry already indexed (issue #709)', async () => {
		const { owner, world } = await fixture();
		const embeddingModel = await resolveModel(db, 'embedding');
		const modelKey = embeddingModelKey(embeddingModel);
		// A real fan-out has to happen against a queue that can actually index, or the jobs it
		// writes cannot be told from jobs that failed for another reason.
		const queue = testQueue({
			backfillUniverseId: world.id,
			embeddingModelFactory: fakeEmbeddingModelFactory()
		});
		try {
			// One entry indexed the ordinary way, before the model ever goes missing: the backfill
			// must leave it alone, because re-embedding a world that is already indexed is how a
			// catch-up turns into a recurring cost.
			const alreadyIndexed = await insertEntry(
				world.id,
				'The Lit Lantern',
				'A tavern with a sign.'
			);
			queue.scheduleIndexOnly({
				universeId: world.id,
				entityId: alreadyIndexed.id,
				entityName: alreadyIndexed.name,
				userId: owner.id,
				locale: 'en'
			});
			const indexedRow = await waitForEntityRow(
				db,
				world.id,
				alreadyIndexed.id,
				(r) => r.status === 'done'
			);
			expect((indexedRow.indexOutcome as IndexOutcome).status).toBe('ok');

			const skippedEntries = await withoutEmbeddingModel(async () => {
				const entries = [];
				for (const name of ['Hollow Deep', 'Saltmarsh Gate', 'The Ashen Ledger']) {
					const row = await insertEntry(world.id, name, `${name} is somewhere in the marsh.`);
					entries.push(row);
					queue.scheduleIndexOnly({
						universeId: world.id,
						entityId: row.id,
						entityName: row.name,
						userId: owner.id,
						locale: 'en'
					});
					const job = await waitForEntityRow(db, world.id, row.id, (r) => r.status === 'done');
					expect((job.indexOutcome as IndexOutcome).status).toBe('no-embedding-model');
				}
				return entries;
			});

			const before = await backfillJobRowsFor(world.id);
			await queue.sweepIndexBackfills();
			await queue.waitForBackfillIdle(world.id, 30_000);

			const [backfill] = await queue.recentBackfills(world.id);
			// `done` means an enumeration came back empty, not that a pass scheduled everything it
			// found: this row went `pending -> claimed -> pending (verifying) -> claimed -> done`,
			// and the counts on it are the *last* pass's, which is why `entities_missing` is zero.
			expect(backfill?.status).toBe('done');
			expect(backfill?.entitiesTotal).toBe(4);
			expect(backfill?.entitiesMissing).toBe(0);

			const after = await backfillJobRowsFor(world.id);
			const fannedOut = after.filter((row) => !before.some((old) => old.id === row.id));
			// Three rows, one per skipped entry, and none for the entry that already had its point.
			// A map rather than the count that used to be here (`entities_scheduled` toBe(3)) or the
			// set that used to sit beside it: the count moved under load without saying which entry
			// had been scheduled twice, and a set of ids cannot see a duplicate at all. This says
			// which entries and how many rows each, which is the claim both of those stood in for
			// (#737, #764).
			expect(rowsPerEntityIgnoringRetries(fannedOut)).toEqual(
				new Map(skippedEntries.map((row) => [row.id, 1]))
			);
			// And the counter agrees with the rows that exist, rather than with a literal somebody
			// would have to keep in step with the fixture.
			expect(backfill?.entitiesScheduled).toBe(fannedOut.length);
			// The shape that makes propagation and audit structurally impossible for these rows, the
			// same guard `scheduleEntityIndexJob` relies on: no diff to name, no revision to blame.
			for (const row of fannedOut) {
				expect(row.oldBody).toBe('');
				expect(row.newBody).toBe('');
				expect(row.triggerRevisionId).toBeNull();
				// There is no actor behind a backfill; the universe's owner is who a zero-credit
				// `index.embed` in their own world belongs to.
				expect(row.userId).toBe(owner.id);
			}

			// Three entries is one batch, so they share a `run_after` - the stagger is per batch of
			// `BACKFILL_SCHEDULE_BATCH`, and what matters here is that a backfill row is never due
			// *before* a save made at the same moment, which is what keeps a GM's propagation ahead
			// of a catch-up they did not ask for. Still a count, and no longer a race detector: the
			// assertion above pins exactly which rows `fannedOut` holds, so a duplicate pass cannot
			// reach this line to add its later `run_after` to the set (which is what made it fail
			// as a second-order symptom in #737).
			const dueTimes = new Set(fannedOut.map((row) => row.runAfter.getTime()));
			expect(dueTimes.size).toBe(1);

			// The deliverable: those three entries are retrievable now, which they were not.
			//
			// `waitForIdle` is deliberately not what waits here. It tracks the ids this *instance's*
			// own `schedule()` calls returned, and a backfill's rows are written by the worker's own
			// statement rather than through that surface, so it answers immediately and proves
			// nothing. The rows themselves are the thing to wait on.
			const gate = skippedEntries.find((row) => row.name === 'Saltmarsh Gate')!;
			for (const entry of skippedEntries) {
				const done = await waitForEntityRow(
					db,
					world.id,
					entry.id,
					(row) => row.status === 'done' && (row.indexOutcome as IndexOutcome).status === 'ok',
					20_000
				);
				const outcome = done.indexOutcome as IndexOutcome;
				if (outcome.status !== 'ok') throw new Error(`backfilled ${outcome.status}`);
				expect(outcome.entityPointWritten).toBe(true);
			}

			const findsGate = 'Saltmarsh Gate';
			const hits = await retrieveForUniverse({
				db,
				embeddingModel: modelKey,
				universeId: world.id,
				queryVector: fakeEmbedVector(
					findsGate,
					embeddingDimensionsFor(embeddingModel.provider, embeddingModel.modelId)
				),
				queryText: findsGate,
				topK: 20,
				threshold: -1
			});
			expect(
				hits.some((hit) => hit.payload.text.includes(gate.name)),
				'an entry skipped for want of an embedding model is retrievable after the backfill'
			).toBe(true);
		} finally {
			await queue.stop();
		}
	}, 45_000);

	it('finds an entry the job rows cannot see, which is why a backfill asks the points (issue #709)', async () => {
		// The completeness claim, as a test rather than an argument. Three entries, none of which
		// has a name point, and only one of which has a `canon_save_job` row carrying
		// `no-embedding-model`:
		//
		//  - one written straight to `entity`, the way `seed-fixture.ts` and `packages/bench` do,
		//    so no job was ever scheduled for it;
		//  - one whose job dead-lettered, so `index_outcome` is null and the status predicate
		//    cannot match it;
		//  - one that genuinely skipped, which is the only one a job-row enumeration can name.
		//
		// A backfill driven off the job rows leaves all three out of retrieval forever. The one
		// driven off the points finds them.
		const { owner, world } = await fixture();
		const embeddingModel = await resolveModel(db, 'embedding');
		const modelKey = embeddingModelKey(embeddingModel);
		const queue = testQueue({
			backfillUniverseId: world.id,
			embeddingModelFactory: fakeEmbeddingModelFactory()
		});
		try {
			const neverScheduled = await insertEntry(world.id, 'Seeded Hold', 'Straight into the table.');
			const deadLettered = await insertEntry(world.id, 'Abandoned Hold', 'Its job gave up.');
			const skipped = await withoutEmbeddingModel(async () => {
				const row = await insertEntry(world.id, 'Skipped Hold', 'Recorded honestly.');
				queue.scheduleIndexOnly({
					universeId: world.id,
					entityId: row.id,
					entityName: row.name,
					userId: owner.id,
					locale: 'en'
				});
				await waitForEntityRow(db, world.id, row.id, (r) => r.status === 'done');
				return row;
			});

			await db.insert(canonSaveJob).values([
				{
					universeId: world.id,
					entityId: deadLettered.id,
					entityName: deadLettered.name,
					userId: owner.id,
					oldBody: '',
					newBody: '',
					locale: 'en',
					status: 'failed',
					attemptCount: 5,
					lastError: 'lease expired after 5 attempt(s)',
					finishedAt: new Date()
				}
			]);

			// What a job-row enumeration would have to work from, measured rather than asserted
			// about: one entity, the one whose run actually recorded the status.
			const rowsCarryingTheStatus = await db
				.selectDistinct({ entityId: canonSaveJob.entityId })
				.from(canonSaveJob)
				.where(
					and(
						eq(canonSaveJob.universeId, world.id),
						sql`${canonSaveJob.indexOutcome}->>'status' = 'no-embedding-model'`
					)
				);
			expect(rowsCarryingTheStatus.map((row) => row.entityId)).toEqual([skipped.id]);

			const before = await backfillJobRowsFor(world.id);
			await queue.sweepIndexBackfills();
			await queue.waitForBackfillIdle(world.id, 30_000);

			const [backfill] = await queue.recentBackfills(world.id);
			expect(backfill?.status).toBe('done');
			// All three, not the one the job rows can name.
			expect(backfill?.entitiesTotal).toBe(3);
			expect(backfill?.entitiesMissing).toBe(0);

			// Which three, and how many rows each, which is the claim `entities_scheduled` only
			// stands in for. #737 made this a count beside a set of ids and #764 is why neither was
			// enough: the count knew a duplicate had happened without saying which entry, and the
			// set could not see one at all. The map says both. `entities_scheduled` is then checked
			// against the rows that exist rather than against a literal, so the counter is asserted
			// to agree with reality instead of being a second, independent guess at it - which is
			// also why it stays `fannedOut.length` rather than 3, since a retry of a job that wrote
			// no point is a fourth row and a fourth `scheduled`, and the counter is right to say so.
			//
			// This is the assertion #777 was filed against, and it is where the retry clause earns
			// its keep: under load, one of these three jobs completes `done`
			// with an error, writes no point, and is correctly scheduled a
			// second time. That is #715 rather than a duplicate, so the map folds it back into the
			// schedule it retries. A second row after one that wrote its point is still a failure.
			const fannedOut = (await backfillJobRowsFor(world.id)).filter(
				(row) => !before.some((old) => old.id === row.id)
			);
			expect(rowsPerEntityIgnoringRetries(fannedOut)).toEqual(
				new Map([
					[neverScheduled.id, 1],
					[deadLettered.id, 1],
					[skipped.id, 1]
				])
			);
			expect(backfill?.entitiesScheduled).toBe(fannedOut.length);

			for (const entry of [neverScheduled, deadLettered, skipped]) {
				const done = await waitForEntityRow(
					db,
					world.id,
					entry.id,
					(row) => row.status === 'done' && (row.indexOutcome as IndexOutcome).status === 'ok',
					20_000
				);
				expect((done.indexOutcome as IndexOutcome).status).toBe('ok');
			}

			const hits = await retrieveForUniverse({
				db,
				embeddingModel: modelKey,
				universeId: world.id,
				queryVector: fakeEmbedVector(
					'Seeded Hold straight into the table',
					embeddingDimensionsFor(embeddingModel.provider, embeddingModel.modelId)
				),
				queryText: 'Seeded Hold straight into the table',
				topK: 20,
				threshold: -1
			});
			expect(
				hits.some((hit) => hit.payload.text.includes('Seeded Hold')),
				'an entry that never had a job row at all is retrievable after the backfill'
			).toBe(true);
		} finally {
			await queue.stop();
		}
	}, 45_000);

	it('tells a retry of a job that wrote no point apart from a second row after one that did (issue #777)', async () => {
		// The test that stops the fix above from being a way of not seeing duplicates any more.
		// `rowsPerEntityIgnoringRetries` exists because a plain count failed on correct behaviour,
		// and the obvious way to get that wrong is to fold *every* second row into the first,
		// which would make every #737, #764, #770 and #775 assertion in this file unfalsifiable in
		// one edit. So both directions are asserted here, against real rows through the real jsonb
		// round trip rather than object literals, because `entityPointWritten` surviving the
		// column is half of what the helper reads.
		const { owner, world } = await fixture();
		const owed = await insertEntry(world.id, 'Owed Hold');
		const alreadyIndexed = await insertEntry(world.id, 'Indexed Hold');
		const deadLettered = await insertEntry(world.id, 'Abandoned Hold');
		const indexed: IndexOutcome = { status: 'ok', chunkCount: 1, entityPointWritten: true };
		const wroteNothing: IndexOutcome = {
			status: 'error',
			errorName: 'Error',
			message: 'Internal Server Error'
		};
		const row = (
			entityId: string,
			at: string,
			status: 'done' | 'failed',
			outcome: IndexOutcome | null
		) => ({
			universeId: world.id,
			entityId,
			entityName: 'whatever',
			userId: owner.id,
			oldBody: '',
			newBody: '',
			locale: 'en',
			status,
			createdAt: new Date(at),
			finishedAt: new Date(at),
			indexOutcome: outcome
		});
		await db.insert(canonSaveJob).values([
			// The #777 shape: the pass scheduled it, the job completed without a point, the next
			// pass scheduled it again. One schedule, twice attempted.
			row(owed.id, '2026-08-25T10:00:00Z', 'done', wroteNothing),
			row(owed.id, '2026-08-25T10:00:01Z', 'done', indexed),
			// The #764 shape, which is the one that must still fail: the first job put the point in
			// the collection and a second row was written for it anyway.
			row(alreadyIndexed.id, '2026-08-25T10:00:00Z', 'done', indexed),
			row(alreadyIndexed.id, '2026-08-25T10:00:01Z', 'done', indexed),
			// A dead letter never reaches `completeCanonSaveJob`, so it has no outcome at all and
			// certainly no point: the row after it is owed, exactly like the errored one.
			row(deadLettered.id, '2026-08-25T10:00:00Z', 'failed', null),
			row(deadLettered.id, '2026-08-25T10:00:01Z', 'done', indexed)
		]);

		expect(rowsPerEntityIgnoringRetries(await backfillJobRowsFor(world.id))).toEqual(
			new Map([
				[owed.id, 1],
				[alreadyIndexed.id, 2],
				[deadLettered.id, 1]
			])
		);

		// And the ordering is read off `created_at` rather than off the caller's, so a caller that
		// hands the rows over newest-first gets the same answer. `backfillJobRowsFor` orders by
		// `run_after`, which these rows do not set, so without the sort inside the helper this is
		// whatever Postgres felt like returning.
		const reversed = [...(await backfillJobRowsFor(world.id))].reverse();
		expect(rowsPerEntityIgnoringRetries(reversed)).toEqual(
			new Map([
				[owed.id, 1],
				[alreadyIndexed.id, 2],
				[deadLettered.id, 1]
			])
		);
	});

	it('a backfill never touches an entry that already has a pending job of its own (issue #709)', async () => {
		// The one thing a catch-up must never do. `scheduleEntityIndexJobRow`'s conflict branch
		// moves `run_after`, which is right for a fresh accept and would be catastrophic here: a
		// backfill row staggered minutes out would push a GM's queued save minutes out with it, and
		// that save's propagation is the one thing `canon_save_job` exists to deliver on time. So
		// the fan-out is `on conflict do nothing`, and this is that assertion.
		const { owner, world } = await fixture();
		const queue = testQueue({
			backfillUniverseId: world.id,
			embeddingModelFactory: fakeEmbeddingModelFactory()
		});
		try {
			const queued = await insertEntry(world.id, 'Queued Hold', 'A save is already waiting.');
			await withoutEmbeddingModel(async () => {
				const row = await insertEntry(world.id, 'Skipped Hold', 'Recorded honestly.');
				queue.scheduleIndexOnly({
					universeId: world.id,
					entityId: row.id,
					entityName: row.name,
					userId: owner.id,
					locale: 'en'
				});
				await waitForEntityRow(db, world.id, row.id, (r) => r.status === 'done');
			});

			// Parked far enough out that it is unambiguously still `pending` when the pass runs,
			// which is what the partial unique index keys on.
			const parkedAt = new Date(Date.now() + 3_600_000);
			const [pendingRow] = await db
				.insert(canonSaveJob)
				.values({
					universeId: world.id,
					entityId: queued.id,
					entityName: queued.name,
					userId: owner.id,
					oldBody: 'before',
					newBody: 'after',
					locale: 'en',
					status: 'pending',
					runAfter: parkedAt
				})
				.returning();

			await queue.sweepIndexBackfills();
			// One pass is enough: this asserts what the fan-out did, not that the catch-up finished.
			// It cannot finish here, because the entry it is waiting on is parked an hour out, and
			// that is correct: a backfill is only `done` once an enumeration comes back empty.
			const deadline = Date.now() + 20_000;
			for (;;) {
				const [row] = await queue.recentBackfills(world.id);
				if (row && row.entitiesScheduled > 0) break;
				if (Date.now() > deadline) throw new Error('the backfill never ran a pass');
				await delay(25);
			}

			const rowsForQueued = await db
				.select()
				.from(canonSaveJob)
				.where(and(eq(canonSaveJob.universeId, world.id), eq(canonSaveJob.entityId, queued.id)));
			expect(rowsForQueued, 'no second row for an entry that already had one').toHaveLength(1);
			expect(rowsForQueued[0]!.id).toBe(pendingRow!.id);
			expect(
				rowsForQueued[0]!.runAfter.getTime(),
				'the queued save is still due exactly when it was'
			).toBe(parkedAt.getTime());
			// And its diff survived: an index-only write into this row would have blanked both
			// bodies and silently dropped the propagation it was scheduled for.
			expect(rowsForQueued[0]!.oldBody).toBe('before');
			expect(rowsForQueued[0]!.newBody).toBe('after');
		} finally {
			await queue.stop();
		}
	}, 45_000);

	it('a second sweep enqueues nothing once every entry has its point, and a new gap enqueues again (issue #709)', async () => {
		const { world } = await fixture();
		const queue = testQueue({
			backfillUniverseId: world.id,
			embeddingModelFactory: fakeEmbeddingModelFactory()
		});
		try {
			await insertEntry(world.id, 'First Hold', 'Written straight to the table.');
			expect(await queue.sweepIndexBackfills()).toContain(world.id);
			await queue.waitForBackfillIdle(world.id, 30_000);
			expect(await queue.recentBackfills(world.id)).toHaveLength(1);

			// Nothing is missing, so nothing is owed.
			expect(await queue.sweepIndexBackfills()).toEqual([]);
			expect(await queue.recentBackfills(world.id)).toHaveLength(1);

			await insertEntry(world.id, 'Second Hold', 'Written later.');
			expect(await queue.sweepIndexBackfills()).toContain(world.id);
			expect(await queue.recentBackfills(world.id)).toHaveLength(2);
		} finally {
			await queue.stop();
		}
	}, 45_000);

	it('gives up on a backfill that cannot make progress, rather than verifying it forever (issue #745)', async () => {
		// #745: `resumeIndexBackfill` documented a dead-letter that could not happen.
		// `claimNextIndexBackfill` consults `maxAttempts` in exactly one place, gated on
		// `status = 'claimed' and lease_expires_at <= now()`, and a pass that finishes cleanly
		// goes back to `pending` with the lease cleared, so the row is never in the state the cap
		// is checked in. The attempts climbed and nothing read them: #737 saw one reach 69 in
		// about thirteen seconds.
		//
		// The stuck shape, which is that issue's own example made reachable: the entry already
		// has a `pending` job of its own parked an hour out, so the fan-out's `on conflict do
		// nothing` writes nothing for it, the point never appears, and every pass re-finds
		// exactly the same shortfall. No pass is ever capped and the missing count never falls,
		// so nothing here is progress and the cap is the only thing that can end it.
		const { owner, world } = await fixture();
		const queue = testQueue({
			backfillUniverseId: world.id,
			maxAttempts: 2,
			embeddingModelFactory: fakeEmbeddingModelFactory()
		});
		try {
			const skipped = await insertEntry(world.id, 'Stuck Hold', 'Recorded, never indexed.');
			await withoutEmbeddingModel(async () => {
				queue.scheduleIndexOnly({
					universeId: world.id,
					entityId: skipped.id,
					entityName: skipped.name,
					userId: owner.id,
					locale: 'en'
				});
				await waitForEntityRow(db, world.id, skipped.id, (r) => r.status === 'done');
			});

			// Parked far enough out that it is unambiguously still `pending` on every pass, which
			// is what the fan-out's partial unique index keys on.
			await db.insert(canonSaveJob).values({
				universeId: world.id,
				entityId: skipped.id,
				entityName: skipped.name,
				userId: owner.id,
				oldBody: 'before',
				newBody: 'after',
				locale: 'en',
				status: 'pending',
				runAfter: new Date(Date.now() + 3_600_000)
			});

			await backfillRowFor(world.id);

			const deadline = Date.now() + 30_000;
			let final: UniverseIndexBackfillRow;
			for (;;) {
				const [row] = await queue.recentBackfills(world.id);
				if (row && row.status === 'failed') {
					final = row;
					break;
				}
				if (Date.now() > deadline) {
					throw new Error(
						`the backfill never gave up (status ${row?.status}, attempts ${row?.attemptCount})`
					);
				}
				await delay(25);
			}

			expect(final.attemptCount, 'gave up at the cap, not before or after it').toBe(2);
			expect(final.entitiesMissing).toBe(1);
			expect(final.finishedAt).not.toBeNull();
			// The record a human reads, since there is no admin surface for this (#709, #761).
			expect(final.lastError).toMatch(
				/gave up after 2 pass\(es\) that reduced nothing: 1 entity\/entities still have no index point/
			);

			// And it stays given up, which is the whole point: the polling stops. Several verify
			// delays (100ms here) pass without the attempts moving or the status changing back.
			await delay(800);
			const [after] = await queue.recentBackfills(world.id);
			expect(after?.status, 'a dead-lettered backfill is not reclaimed').toBe('failed');
			expect(after?.attemptCount, 'and it stops counting').toBe(2);
		} finally {
			await queue.stop();
		}
	}, 45_000);

	// The two halves of "what counts as progress", driven against the store directly. These
	// deliberately do not call `claimNextIndexBackfill`: it claims the oldest *due* row in the
	// whole table, so in this file's shared database it would claim whatever backfill another
	// test just enqueued. Bumping the attempt count on a row this test created is the same
	// write the claim makes, scoped to a row it owns, which is the rule this repo learned from
	// #658, #682, #691 and #737.
	async function backfillRowFor(worldId: string) {
		const [row] = await db
			.insert(universeIndexBackfill)
			.values({ universeId: worldId, reason: MISSING_POINTS_REASON })
			.returning();
		if (!row) throw new Error('backfill insert returned no row');
		return row;
	}

	/** Exactly what claiming the row does to it: one more attempt, and the lease the pass will
	 * present with every write it makes. Returned rather than left implicit, because since #767
	 * `resumeIndexBackfill` refuses a write whose token does not match the row, so a test that
	 * bumps the attempts without taking a lease is a test of the fence rather than of the cap. */
	async function claimLike(
		id: string,
		leaseMs = 60_000,
		holder = randomUUID()
	): Promise<BackfillLease> {
		const leaseHolder = holder;
		const leaseExpiresAt = new Date(Date.now() + leaseMs);
		await db
			.update(universeIndexBackfill)
			.set({
				attemptCount: sql`${universeIndexBackfill.attemptCount} + 1`,
				status: 'claimed',
				leaseHolder,
				leaseExpiresAt
			})
			.where(eq(universeIndexBackfill.id, id));
		return { id, leaseHolder, leaseExpiresAt };
	}

	function pass(lease: BackfillLease, entitiesMissing: number, entitiesTotal = 10) {
		return resumeIndexBackfill(db, lease, {
			entitiesTotal,
			entitiesMissing,
			scheduled: 0,
			nextRunAfterMs: 0,
			maxAttempts: 2
		});
	}

	function backfillById(id: string) {
		return db
			.select()
			.from(universeIndexBackfill)
			.where(eq(universeIndexBackfill.id, id))
			.then((rows) => rows[0]);
	}

	it('counts only the passes that reduced nothing, so a slow backfill is never given up on (issue #745)', async () => {
		// The reason the cap is safe to enforce at all. Before #745 the only thing that reset the
		// attempts was a *capped* pass, and a universe under the per-pass cap whose index jobs
		// simply drain more slowly than one verify delay produces no capped pass at all: it would
		// have spent its attempts while perfectly healthy and been dead-lettered mid-catch-up.
		const { world } = await fixture();
		const row = await backfillRowFor(world.id);

		// First pass has nothing to compare against, so it cannot be a pass that reduced nothing.
		expect((await pass(await claimLike(row.id), 5)).deadLettered).toBe(false);
		expect((await backfillById(row.id))?.attemptCount).toBe(0);

		// The shortfall keeps shrinking: points are landing and the queue is draining, so the
		// attempts keep resetting however many passes it takes.
		for (const missing of [4, 3, 2, 1]) {
			expect(
				(await pass(await claimLike(row.id), missing)).deadLettered,
				`missing ${missing}`
			).toBe(false);
			const current = await backfillById(row.id);
			expect(current?.attemptCount, `missing ${missing}`).toBe(0);
			expect(current?.status).toBe('pending');
		}

		// Entries written meanwhile: more is missing than at the last pass, and more has its point
		// too, so it is still draining.
		for (const [missing, total] of [
			[5, 20],
			[9, 30],
			[12, 40]
		] as const) {
			expect((await pass(await claimLike(row.id), missing, total)).deadLettered).toBe(false);
			expect((await backfillById(row.id))?.attemptCount, `total ${total}`).toBe(0);
		}
	}, 45_000);

	it('gives up on a large world whose entries all fail, however much is left to schedule', async () => {
		// More entries than one pass takes, and every job ending without a point: a provider that
		// is down. Each pass fills its cap, which is not progress.
		const { world } = await fixture();
		await db.insert(entity).values(
			Array.from({ length: 2001 }, (_, i) => ({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: `Hold ${i}`,
				slug: `hold-${i}`
			}))
		);
		const row = await backfillRowFor(world.id);
		const { handlers } = createIndexBackfills({
			db,
			leaseMs: 60_000,
			sweepIntervalMs: 60_000,
			staggerMs: 300,
			verifyDelayMs: 100,
			retryCooldownMs: HOUR_MS,
			retryCooldownMaxMs: HOUR_MS,
			maxAttempts: 2
		});
		const failingPass = async () => {
			const lease = await claimLike(row.id);
			await handlers.run({ ...(await backfillById(row.id))!, ...lease });
			await db
				.update(canonSaveJob)
				.set({ status: 'done', finishedAt: new Date() })
				.where(eq(canonSaveJob.universeId, world.id));
			return (await backfillById(row.id))!;
		};
		const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		try {
			expect((await failingPass()).status).toBe('pending');
			expect((await failingPass()).status).toBe('pending');
			expect((await failingPass()).status).toBe('failed');
		} finally {
			log.mockRestore();
			errors.mockRestore();
			await db.delete(universe).where(eq(universe.id, world.id));
		}
	}, 45_000);

	it('gives up once the attempts are spent on passes that reduced nothing (issue #745)', async () => {
		const { world } = await fixture();
		const row = await backfillRowFor(world.id);

		// Establish a shortfall to compare against.
		await pass(await claimLike(row.id), 3);
		expect((await backfillById(row.id))?.attemptCount).toBe(0);

		// Two passes that reduce nothing. The first is under the cap and resumes.
		expect((await pass(await claimLike(row.id), 3)).deadLettered).toBe(false);
		const midway = await backfillById(row.id);
		expect(midway?.attemptCount, 'the attempts are kept rather than reset').toBe(1);
		expect(midway?.status).toBe('pending');

		// The second reaches `maxAttempts`, and this is where the promise in the comment is now
		// actually kept.
		const gaveUp = await pass(await claimLike(row.id), 3);
		expect(gaveUp.deadLettered).toBe(true);
		expect(gaveUp.attemptCount).toBe(2);

		const failed = await backfillById(row.id);
		expect(failed?.status).toBe('failed');
		expect(failed?.finishedAt).not.toBeNull();
		expect(failed?.leaseHolder).toBeNull();
		expect(failed?.lastError).toMatch(/gave up after 2 pass\(es\) that reduced nothing: 3 entity/);
		// Terminal releases the partial unique index, so a genuinely new skip can enqueue a fresh
		// backfill later, and since #761 the sweep also offers this universe another go once its
		// cooldown is up. The row itself stays `failed`: what recovers is the universe.
		expect(failed?.entitiesMissing).toBe(3);
	}, 45_000);

	// #761: the way back. These drive `enqueueRetriesForDeadLetteredBackfills` directly for the
	// same reason the two above drive `resumeIndexBackfill` directly, and with one extra care.
	// The function is global over the table by design, so it can and will return universes other
	// tests dead-lettered; every assertion here is therefore membership of a universe this test
	// created rather than a count of what came back, which is the rule from #658, #682, #691 and
	// #737. The cooldowns are an hour and up so that another test's row, dead-lettered seconds
	// ago, cannot qualify and change what this one sees.
	const HOUR_MS = 3600_000;

	async function deadLetteredBackfill(
		worldId: string,
		ago: { requestedMs: number; finishedMs: number }
	) {
		const now = Date.now();
		const [row] = await db
			.insert(universeIndexBackfill)
			.values({
				universeId: worldId,
				reason: MISSING_POINTS_REASON,
				status: 'failed',
				requestedAt: new Date(now - ago.requestedMs),
				finishedAt: new Date(now - ago.finishedMs),
				attemptCount: 2,
				entitiesMissing: 3,
				lastError: 'gave up after 2 pass(es) that reduced nothing: 3 entity/entities'
			})
			.returning();
		if (!row) throw new Error('backfill insert returned no row');
		return row;
	}

	function backfillsFor(worldId: string) {
		return db
			.select()
			.from(universeIndexBackfill)
			.where(eq(universeIndexBackfill.universeId, worldId))
			.orderBy(desc(universeIndexBackfill.requestedAt));
	}

	function retry(baseCooldownMs: number, maxCooldownMs = 7 * 24 * HOUR_MS) {
		return enqueueRetriesForDeadLetteredBackfills(db, { baseCooldownMs, maxCooldownMs });
	}

	/** Runs `sweep` while a delete of row `id` (a universe, or an entry) is under way: the row is
	 * locked, and deleted (cascades and all) only once the sweep waits on it, which is the order
	 * that deadlocks a writer holding something the cascade needs. */
	async function deletedMidSweep<T>(
		id: string,
		sweep: () => Promise<T>,
		table: typeof universe | typeof entity = universe
	): Promise<T> {
		const deleter = createDb(DATABASE_URL, { max: 1 });
		const watcher = createDb(DATABASE_URL, { max: 1 });
		try {
			let commit!: () => void;
			const held = new Promise<void>((resolve) => (commit = resolve));
			let deleted!: () => void;
			const gone = new Promise<void>((resolve) => (deleted = resolve));
			const deletion = deleter.transaction(async (tx) => {
				await tx.select({ id: table.id }).from(table).where(eq(table.id, id)).for('update');
				deleted();
				await held;
				await tx.delete(table).where(eq(table.id, id));
			});
			await gone;
			const swept = sweep();
			// Settled or not, the delete has to commit for anything to end.
			swept.catch(() => {});
			await vi.waitFor(
				async () => {
					const [row] = await watcher.execute<{ n: number }>(sql`
						select count(*)::int as n from pg_stat_activity
						where datname = current_database() and wait_event_type = 'Lock'
							and (query like '%universe_index_backfill%' or query like '%key share%')
					`);
					expect(row!.n).toBeGreaterThan(0);
				},
				{ timeout: 5_000, interval: 20 }
			);
			commit();
			await deletion;
			return await swept;
		} finally {
			await closeDb(deleter);
			await closeDb(watcher);
		}
	}

	it('skips a universe deleted while the sweep was enqueuing its retry (LOR-1373)', async () => {
		const { world } = await fixture();
		await deadLetteredBackfill(world.id, { requestedMs: 3 * HOUR_MS, finishedMs: 2 * HOUR_MS });

		await expect(deletedMidSweep(world.id, () => retry(HOUR_MS))).resolves.not.toContain(world.id);
	});

	it('skips a universe deleted while the sweep was enqueuing what it is missing (LOR-1373)', async () => {
		const { world } = await fixture();
		await insertEntry(world.id, 'Cairnmouth');

		await expect(
			deletedMidSweep(world.id, () => enqueueMissingPointBackfills(db, 'any/model', world.id))
		).resolves.not.toContain(world.id);
	});

	it('gives a dead-lettered backfill another go once its cooldown is up (issue #761)', async () => {
		// The sweep for missing points leaves a universe that gave up alone, so this is its way back.
		const { world } = await fixture();
		await deadLetteredBackfill(world.id, { requestedMs: 3 * HOUR_MS, finishedMs: 2 * HOUR_MS });

		expect(await retry(HOUR_MS)).toContain(world.id);

		const rows = await backfillsFor(world.id);
		const fresh = rows[0];
		expect(fresh?.reason).toBe(RETRY_AFTER_DEAD_LETTER_REASON);
		expect(fresh?.status).toBe('pending');
		// A new row, so the shortfall history is reset by construction: a full attempt budget and
		// a first pass with nothing to compare against. Carrying the old numbers forward would
		// dead-letter it immediately and make the retry a no-op.
		expect(fresh?.attemptCount).toBe(0);
		expect(fresh?.entitiesMissing).toBeNull();
		expect(fresh?.finishedAt).toBeNull();
		// The dead letter is kept rather than rewritten: it is the record of what happened.
		expect(rows[1]?.status).toBe('failed');

		// Self-limiting without a watermark of its own. The universe's newest row is `pending`
		// now, so the next sweep sees that instead of the `failed` one and writes nothing, which
		// is what stops this becoming #745's unbounded poll with extra rows in the table.
		expect(await retry(HOUR_MS)).not.toContain(world.id);
		expect(await backfillsFor(world.id)).toHaveLength(2);
	}, 45_000);

	it('leaves a dead-lettered backfill alone until its cooldown has elapsed (issue #761)', async () => {
		// The cooldown is the whole design. A retry that starts immediately re-verifies the same
		// unfixable entity and spends another `maxAttempts` passes proving it, which is the loop
		// #745 removed.
		const { world } = await fixture();
		await deadLetteredBackfill(world.id, { requestedMs: HOUR_MS, finishedMs: 60_000 });

		expect(await retry(HOUR_MS)).not.toContain(world.id);
		expect(await backfillsFor(world.id)).toHaveLength(1);
	}, 45_000);

	it('doubles the cooldown per dead letter, and a finished catch-up ends the episode (issue #761)', async () => {
		// A universe on its second dead letter waits twice as long, so one that nobody fixes
		// converges on a scroll a week rather than one every verify delay.
		const { world } = await fixture();
		await deadLetteredBackfill(world.id, { requestedMs: 9 * HOUR_MS, finishedMs: 8 * HOUR_MS });
		const second = await deadLetteredBackfill(world.id, {
			requestedMs: 7 * HOUR_MS,
			finishedMs: 90 * 60_000
		});

		// 90 minutes is past one hour and short of two, so the first cooldown would have fired
		// and the second does not.
		expect(await retry(HOUR_MS)).not.toContain(world.id);
		// Clamped by the ceiling, the doubling stops mattering.
		expect(await retry(HOUR_MS, HOUR_MS)).toContain(world.id);

		// Undo that retry so the row this test owns is the newest again, then move the second
		// dead letter far enough back that two hours have genuinely passed.
		await db
			.delete(universeIndexBackfill)
			.where(
				and(
					eq(universeIndexBackfill.universeId, world.id),
					eq(universeIndexBackfill.reason, RETRY_AFTER_DEAD_LETTER_REASON)
				)
			);
		await db
			.update(universeIndexBackfill)
			.set({ finishedAt: new Date(Date.now() - 3 * HOUR_MS) })
			.where(eq(universeIndexBackfill.id, second.id));
		expect(await retry(HOUR_MS)).toContain(world.id);
	}, 45_000);

	it('counts failures from the last finished catch-up, not from the beginning of time (issue #761)', async () => {
		// A universe that dead-lettered, was retried and finished has had its cause fixed. If it
		// ever fails again that is a new problem, and it starts at the base cooldown instead of
		// inheriting a week-long interval from history nobody remembers.
		const { world } = await fixture();
		await deadLetteredBackfill(world.id, { requestedMs: 9 * HOUR_MS, finishedMs: 9 * HOUR_MS });
		await db.insert(universeIndexBackfill).values({
			universeId: world.id,
			reason: RETRY_AFTER_DEAD_LETTER_REASON,
			status: 'done',
			requestedAt: new Date(Date.now() - 8 * HOUR_MS),
			finishedAt: new Date(Date.now() - 8 * HOUR_MS)
		});
		await deadLetteredBackfill(world.id, {
			requestedMs: 7 * HOUR_MS,
			finishedMs: 90 * 60_000
		});

		// Two `failed` rows in the table and one in the episode, so 90 minutes is enough. Counting
		// every failure ever would have made this wait two hours.
		expect(await retry(HOUR_MS)).toContain(world.id);
	}, 45_000);

	it('retries nothing for a universe whose catch-up finished or is still running (issue #761)', async () => {
		const { world: finished } = await fixture();
		await db.insert(universeIndexBackfill).values({
			universeId: finished.id,
			reason: MISSING_POINTS_REASON,
			status: 'done',
			requestedAt: new Date(Date.now() - 9 * HOUR_MS),
			finishedAt: new Date(Date.now() - 9 * HOUR_MS)
		});

		// A universe still working through a catch-up, whose previous one gave up long ago. The
		// `failed` row is old enough to qualify on its own, and must not, or a retry would be
		// enqueued alongside work already in flight.
		const { world: running } = await fixture();
		await deadLetteredBackfill(running.id, {
			requestedMs: 9 * HOUR_MS,
			finishedMs: 9 * HOUR_MS
		});
		await db.insert(universeIndexBackfill).values({
			universeId: running.id,
			reason: RETRY_AFTER_DEAD_LETTER_REASON,
			status: 'claimed',
			requestedAt: new Date(Date.now() - 8 * HOUR_MS)
		});

		const retried = await retry(HOUR_MS);
		expect(retried).not.toContain(finished.id);
		expect(retried).not.toContain(running.id);
		expect(await backfillsFor(finished.id)).toHaveLength(1);
		expect(await backfillsFor(running.id)).toHaveLength(2);
	}, 45_000);

	it("the worker's own sweep is what offers the retry, with no admin surface (issue #761)", async () => {
		// The wiring, not the query: everything above drives the store directly, so it would all
		// pass with `enqueueRetriesForDeadLetteredBackfills` never called from anywhere. What makes
		// this a way back rather than a function nobody runs is that the sweep the worker already
		// fires on its own timer performs it, so a dead-lettered universe recovers with nobody
		// pressing anything. #709 established there is no surface to press.
		//
		// The queue is stopped before the row exists, so `sweepIndexBackfills()` is called with no
		// poller racing it for the row it writes.
		const { world } = await fixture();
		const queue = testQueue({ backfillUniverseId: world.id, backfillRetryCooldownMs: HOUR_MS });
		await queue.stop();
		await deadLetteredBackfill(world.id, { requestedMs: 3 * HOUR_MS, finishedMs: 2 * HOUR_MS });

		expect(await queue.sweepIndexBackfills()).toContain(world.id);
		const rows = await backfillsFor(world.id);
		expect(rows[0]?.reason).toBe(RETRY_AFTER_DEAD_LETTER_REASON);
		expect(rows[0]?.status).toBe('pending');
	}, 45_000);

	it('a real dead letter comes back on the cooldown, spends its own budget and gives up again (issues #762, #766, #761)', async () => {
		// The three changes this mechanism took today have to compose, and every other test here
		// asserts one of them in isolation: the ones above hand `enqueueRetriesForDeadLettered-
		// Backfills` a row inserted as `failed`, which proves the query and proves nothing about
		// how a row gets there. This one takes the long way round and never writes a status.
		//
		// The stuck shape is #745's: the entry has a `pending` job of its own parked an hour out,
		// so the fan-out writes nothing for it and the point never appears. #762's own end-to-end
		// test already covers that shape reaching `failed`, and it did so before #766, so the
		// claim here is not that #766 made the bound fireable. It is narrower and it is about
		// #766's two halves being coupled: once `pass` is sliced from `schedulable` rather than
		// from `missing`, `capped` has to be measured against `schedulable` too. Measured against
		// `missing` it reads 1 > 0 on this shape, which reports progress, resets the attempts and
		// makes the bound unreachable on exactly the universe it exists for. I checked that by
		// mutation rather than by reasoning: with `capped` left on `missing` and `pass` on
		// `schedulable`, the first phase below never gets a `failed` row and times out with
		// `status claimed, attempts 1`. What this test adds over the three separately is that the
		// `failed` row it retries is one the product produced, not one inserted as `failed`.
		const { owner, world } = await fixture();
		const queue = testQueue({
			backfillUniverseId: world.id,
			maxAttempts: 2,
			backfillRetryCooldownMs: HOUR_MS,
			embeddingModelFactory: fakeEmbeddingModelFactory()
		});
		try {
			const skipped = await insertEntry(world.id, 'Returning Hold', 'Recorded, never indexed.');
			await withoutEmbeddingModel(async () => {
				queue.scheduleIndexOnly({
					universeId: world.id,
					entityId: skipped.id,
					entityName: skipped.name,
					userId: owner.id,
					locale: 'en'
				});
				await waitForEntityRow(db, world.id, skipped.id, (r) => r.status === 'done');
			});
			await db.insert(canonSaveJob).values({
				universeId: world.id,
				entityId: skipped.id,
				entityName: skipped.name,
				userId: owner.id,
				oldBody: 'before',
				newBody: 'after',
				locale: 'en',
				status: 'pending',
				runAfter: new Date(Date.now() + 3_600_000)
			});

			const settle = async (label: string): Promise<UniverseIndexBackfillRow> => {
				const deadline = Date.now() + 30_000;
				for (;;) {
					const [row] = await queue.recentBackfills(world.id);
					if (row && row.status === 'failed') return row;
					if (Date.now() > deadline) {
						throw new Error(`${label}: status ${row?.status}, attempts ${row?.attemptCount}`);
					}
					await delay(25);
				}
			};

			await backfillRowFor(world.id);
			const first = await settle('the first backfill never gave up');
			expect(first.reason).toBe(MISSING_POINTS_REASON);
			expect(first.attemptCount).toBe(2);
			expect(first.entitiesMissing).toBe(1);

			// Only the clock is moved, never a status: the row above is a real dead letter and the
			// row below will be a real one. An hour of cooldown is not worth spending in real
			// seconds, and backdating this one rather than shortening the cooldown keeps the sweep
			// from also retrying whatever another test in this file dead-lettered a moment ago.
			await db
				.update(universeIndexBackfill)
				.set({ finishedAt: new Date(Date.now() - 2 * HOUR_MS) })
				.where(eq(universeIndexBackfill.id, first.id));

			expect(await queue.sweepIndexBackfills()).toContain(world.id);
			const retried = await settle('the retried backfill never gave up');
			expect(retried.id, 'a new row, not the old one reopened').not.toBe(first.id);
			expect(retried.reason).toBe(RETRY_AFTER_DEAD_LETTER_REASON);
			// Its own full budget, spent on its own passes. The history reset is the point of it
			// being a new row: had it inherited the shortfall it would have had nothing to reduce
			// and no attempts left to reduce it in.
			expect(retried.attemptCount).toBe(2);
			expect(retried.entitiesMissing).toBe(1);
			expect(retried.lastError).toMatch(/gave up after 2 pass\(es\) that reduced nothing: 1 /);

			// And it converges rather than spinning: two rows for this universe, both terminal, and
			// the next cooldown is twice as long because the episode now has two failures in it.
			const all = await backfillsFor(world.id);
			expect(all.map((r) => r.status)).toEqual(['failed', 'failed']);
			expect(await queue.sweepIndexBackfills()).not.toContain(world.id);
		} finally {
			await queue.stop();
		}
	}, 45_000);

	/**
	 * Issue #767. #764 closed the window between one pass's two reads and its own write; this is
	 * the same argument for two passes, which each hold their own observation and neither of
	 * which can see the other's.
	 *
	 * The pair below is the store-level half: every write a pass can make, offered with a token
	 * that has been superseded, and then the identical write offered with the live one. It is
	 * four assertions rather than one because the fan-out is not the only damage a stale pass
	 * did (the issue names `resumeIndexBackfill` and `completeIndexBackfill` too: moving
	 * `run_after`, zeroing the attempts #762 counts, or marking `done` a backfill somebody else
	 * is working on), and because a fence that refuses the live holder as well would pass a test
	 * that only checks the refusals.
	 */
	it('refuses every write from a pass whose lease has been superseded (issue #767)', async () => {
		const { world } = await fixture();
		const created = await insertEntry(world.id, 'Fenced Hold');
		const row = await backfillRowFor(world.id);
		const fanOut = (lease: BackfillLease) =>
			fanOutIndexBackfill(db, lease, {
				universeId: world.id,
				model: 'any/model',
				locale: 'en',
				limit: 2000,
				batchSize: 25,
				staggerMs: 300
			});

		// Two claims of the same row, which is what a lease expiring under a live pass produces:
		// the first pass keeps a token nothing told it was stale.
		const stale = await claimLike(row.id);
		const live = await claimLike(row.id);

		// What is missing is still counted, so that a refusal and an empty universe differ.
		expect(await fanOut(stale)).toEqual({
			fenced: true,
			total: 1,
			missing: 1,
			schedulable: 1,
			chosen: 0,
			inserted: 0
		});
		expect(await backfillJobRowsFor(world.id), 'no fan-out from a stale pass').toEqual([]);
		expect(await pass(stale, 3)).toEqual({
			applied: false,
			deadLettered: false,
			attemptCount: 0
		});
		expect(
			await completeIndexBackfill(db, stale, {
				entitiesTotal: 1,
				entitiesMissing: 0,
				scheduled: 0
			})
		).toBe(false);
		expect(await requeueIndexBackfill(db, stale, { message: 'stale', retryMs: 1000 })).toBe(false);

		// Nothing of the live pass's row moved: not the status, not the lease, not the attempt
		// count #762's give-up rule reads, not the shortfall it compares against.
		const untouched = await backfillById(row.id);
		expect(untouched?.status).toBe('claimed');
		expect(untouched?.leaseHolder).toBe(live.leaseHolder);
		expect(untouched?.attemptCount).toBe(2);
		expect(untouched?.entitiesMissing).toBeNull();
		expect(untouched?.lastError).toBeNull();
		expect(untouched?.finishedAt).toBeNull();

		// The live holder's identical writes all land, so the fence discriminates rather than
		// refusing everything.
		expect(await fanOut(live)).toMatchObject({ fenced: false, chosen: 1, inserted: 1 });
		expect(rowsPerEntityIgnoringRetries(await backfillJobRowsFor(world.id))).toEqual(
			new Map([[created.id, 1]])
		);
		expect((await pass(live, 3)).applied).toBe(true);
		expect((await backfillById(row.id))?.entitiesMissing).toBe(3);

		// And the two clauses that are not about the holder at all. A fresh claim by the *same*
		// holder supersedes its own earlier token, which is why the fence compares
		// `lease_expires_at` and not just `lease_holder`: a poller's holder is one `randomUUID()`
		// for the life of the instance, so an instance reclaiming its own row would keep it
		// identical.
		//
		// **The two lease lengths are load-bearing and this test was flaky without them.** With
		// both claims at 60s it passed on this box for three runs and failed on CI's first: two
		// `new Date(Date.now() + 60_000)` inside the same millisecond are the same timestamp, so
		// the second claim superseded nothing and the fence correctly accepted the first token.
		// Which is a true limit of the token worth stating rather than hiding: `(holder, expiry)`
		// is unique per claim only because a real reclaim is separated from the claim it replaces
		// by at least the lease it waited out, and because `maxConcurrent: 1` stops one poller
		// running two passes over one row at once. Two claims a millisecond apart, by one holder,
		// with one lease length, is a shape the claim path cannot produce and this test could.
		const holder = randomUUID();
		const first = await claimLike(row.id, 60_000, holder);
		const second = await claimLike(row.id, 90_000, holder);
		expect(first.leaseHolder).toBe(second.leaseHolder);
		expect(
			second.leaseExpiresAt?.getTime(),
			'the second claim really did move the expiry, or this asserts nothing'
		).not.toBe(first.leaseExpiresAt?.getTime());
		expect(await requeueIndexBackfill(db, first, { message: 'superseded', retryMs: 1000 })).toBe(
			false
		);
		expect(await requeueIndexBackfill(db, second, { message: 'live', retryMs: 1000 })).toBe(true);

		// A lease that simply ran out, with nobody having reclaimed it. Refused too, and that is
		// the clause that bounds how stale a write may be: no write is ever made from an
		// observation older than one lease, whether or not a second pass exists yet.
		const expired = await claimLike(row.id, -1000);
		expect(await requeueIndexBackfill(db, expired, { message: 'expired', retryMs: 1000 })).toBe(
			false
		);
	}, 45_000);

	it('waits for an entry being deleted and leaves it out, without failing the pass (issue #774)', async () => {
		// Two connections: the deletion holds the entry's row uncommitted while the pass runs.
		// Without the lock on the chosen entries the insert waits on the foreign key instead and
		// then raises 23503, which loses every row of the pass.
		const { world } = await fixture();
		const kept = await insertEntry(world.id, 'Present Hold');
		const doomed = await insertEntry(world.id, 'Doomed Hold');
		const row = await backfillRowFor(world.id);
		const lease = await claimLike(row.id);

		const pass = await deletedMidSweep(
			doomed.id,
			() =>
				fanOutIndexBackfill(db, lease, {
					universeId: world.id,
					model: 'any/model',
					locale: 'en',
					limit: 2000,
					batchSize: 25,
					staggerMs: 300
				}),
			entity
		);

		expect(pass).toMatchObject({ fenced: false, inserted: 1 });
		expect(rowsPerEntityIgnoringRetries(await backfillJobRowsFor(world.id))).toEqual(
			new Map([[kept.id, 1]])
		);
	}, 45_000);

	it('lets a world be deleted while a pass is scheduling its entries', async () => {
		const { world } = await fixture();
		await insertEntry(world.id, 'Doomed Hold');
		const row = await backfillRowFor(world.id);
		const lease = await claimLike(row.id);

		await expect(
			deletedMidSweep(world.id, () =>
				fanOutIndexBackfill(db, lease, {
					universeId: world.id,
					model: 'any/model',
					locale: 'en',
					limit: 2000,
					batchSize: 25,
					staggerMs: 300
				})
			)
		).resolves.toMatchObject({ fenced: true, inserted: 0 });
	}, 45_000);

	it('a reclaimed pass stops at the fan-out, and says so (issue #767)', async () => {
		const { world } = await fixture();
		await insertEntry(world.id, 'Reclaimed Hold');
		const row = await backfillRowFor(world.id);
		const stale = await claimLike(row.id);
		const live = await claimLike(row.id, 90_000);
		const { handlers } = createIndexBackfills({
			db,
			leaseMs: 60_000,
			sweepIntervalMs: 60_000,
			staggerMs: 300,
			verifyDelayMs: 100,
			retryCooldownMs: HOUR_MS,
			retryCooldownMaxMs: HOUR_MS,
			maxAttempts: 5
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		try {
			await handlers.run({ ...row, ...stale });

			const abandoned = warn.mock.calls
				.map(([line]) => String(line))
				.filter((line) => line.includes('universe_index_backfill_pass_abandoned'));
			expect(abandoned).toHaveLength(1);
			expect(abandoned[0]).toContain('"refused":"fan-out"');
			expect(await backfillJobRowsFor(world.id)).toEqual([]);
			const after = await backfillById(row.id);
			expect(after?.status).toBe('claimed');
			expect(after?.leaseExpiresAt?.getTime()).toBe(live.leaseExpiresAt?.getTime());
		} finally {
			warn.mockRestore();
			await db
				.update(universeIndexBackfill)
				.set({ status: 'done', finishedAt: new Date() })
				.where(eq(universeIndexBackfill.id, row.id));
		}
	});

	/** A universe with `count` empty entries, and the rows a reading pass queues for them. */
	async function readingPassFixture(count: number) {
		const { owner, world } = await fixture();
		const entries = await db
			.insert(entity)
			.values(
				Array.from({ length: count }, (_, i) => ({
					universeId: world.id,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: `Waiting ${i}`,
					slug: unique('waiting'),
					body: 'Old body.'
				}))
			)
			.returning();
		const revisions = await db
			.insert(revision)
			.values(
				entries.map((row) => ({
					universeId: world.id,
					entityId: row.id,
					authorKind: 'human' as const,
					authorUserId: owner.id,
					name: row.name,
					aliases: [],
					body: row.body
				}))
			)
			.returning();
		const pass = {
			universeId: world.id,
			userId: owner.id,
			locale: 'en' as const,
			entries: entries.map((row, i) => ({
				entityId: row.id,
				entityName: row.name,
				revisionId: revisions[i]!.id
			}))
		};
		const save = (at: number, debounceMs: number) =>
			scheduleCanonSaveJobRow(
				db,
				{
					universeId: world.id,
					entityId: entries[at]!.id,
					entityName: entries[at]!.name,
					userId: owner.id,
					oldBody: 'Old body.',
					newBody: 'New body.',
					triggerRevisionId: revisions[at]!.id,
					locale: 'en'
				},
				debounceMs
			);
		const rows = () => db.select().from(canonSaveJob).where(eq(canonSaveJob.universeId, world.id));
		/** The next job of this universe a worker would take, or null. */
		const claim = async () => {
			for (;;) {
				const row = await claimNextCanonSaveJob(db, {
					leaseHolder: 'reading-pass-test',
					leaseMs: 60_000,
					maxAttempts: 5
				});
				if (!row || row.universeId === world.id) return row;
			}
		};
		const clear = () => db.delete(canonSaveJob).where(eq(canonSaveJob.universeId, world.id));
		return { owner, world, entries, pass, save, rows, claim, clear };
	}

	it('keeps what a save replaced when it lands on a queued reading (LOR-1303)', async () => {
		const f = await readingPassFixture(1);
		await scheduleEntityIndexJobRow(
			db,
			{
				universeId: f.world.id,
				entityId: f.entries[0]!.id,
				entityName: f.entries[0]!.name,
				userId: f.owner.id,
				locale: 'en',
				readRevisionId: f.pass.entries[0]!.revisionId
			},
			600_000
		);
		await f.save(0, 600_000);
		const [row] = await f.rows();
		expect([row!.oldBody, row!.newBody, row!.readingOnly]).toEqual([
			'Old body.',
			'New body.',
			false
		]);
		await f.clear();
	});

	it('staggers the reading pass and takes every other due job before it (LOR-1303)', async () => {
		const f = await readingPassFixture(3);
		await f.save(2, 600_000);
		const before = Date.now();
		await scheduleReadingPassRows(db, f.pass, { batch: 2, staggerMs: 600_000 });
		// A second press adds nothing, and the pending save keeps its own time and bodies.
		await scheduleReadingPassRows(db, f.pass, { batch: 2, staggerMs: 600_000 });
		const byEntry = new Map((await f.rows()).map((row) => [row.entityId, row]));
		expect(byEntry.size).toBe(3);
		const [first, second, saved] = f.entries.map((e) => byEntry.get(e.id)!);
		expect([first!.readingOnly, second!.readingOnly, saved!.readingOnly]).toEqual([
			true,
			true,
			false
		]);
		expect(second!.runAfter).toEqual(first!.runAfter);
		expect(saved!.newBody).toBe('New body.');
		expect(saved!.runAfter.getTime()).toBeGreaterThanOrEqual(before + 500_000);

		// Due in the past: both pass rows would go first by `run_after` alone.
		await db
			.update(canonSaveJob)
			.set({ runAfter: new Date(Date.now() - 60_000) })
			.where(and(eq(canonSaveJob.universeId, f.world.id), eq(canonSaveJob.readingOnly, true)));
		await db
			.update(canonSaveJob)
			.set({ runAfter: new Date(Date.now() - 1000) })
			.where(eq(canonSaveJob.id, saved!.id));
		expect((await f.claim())?.id).toBe(saved!.id);
		await f.clear();

		const later = await readingPassFixture(3);
		await scheduleReadingPassRows(db, later.pass, { batch: 2, staggerMs: 600_000 });
		const staggered = new Map((await later.rows()).map((row) => [row.entityId, row]));
		const [a, , c] = later.entries.map((e) => staggered.get(e.id)!);
		expect(c!.runAfter.getTime() - a!.runAfter.getTime()).toBe(600_000);
		await later.clear();
	});

	it('does not read an entry from the pass while a job of it is running (LOR-1303)', async () => {
		const f = await readingPassFixture(1);
		await f.save(0, 0);
		const running = (await f.claim())!;
		await scheduleReadingPassRows(db, f.pass, { batch: 2, staggerMs: 600_000 });
		expect(await f.claim()).toBeNull();
		await completeCanonSaveJob(db, running.id, {
			propagation: { status: 'no-change' },
			audit: { status: 'no-change' },
			index: { status: 'no-change' },
			reading: { status: 'no-change' }
		});
		expect((await f.claim())?.readingOnly).toBe(true);
		await f.clear();
	});

	it('only reads on a job of the reading pass, and indexes nothing (LOR-1303)', async () => {
		const f = await readingPassFixture(1);
		const queue = testQueue();
		try {
			queue.scheduleReadingPass(f.pass);
			await queue.waitForIdle();
			const [row] = await f.rows();
			expect([row!.indexOutcome, row!.propagationOutcome, row!.auditOutcome]).toEqual([
				{ status: 'no-change' },
				{ status: 'no-change' },
				{ status: 'no-change' }
			]);
			expect(row!.readingOutcome).not.toEqual({ status: 'no-change' });
		} finally {
			await queue.stop();
		}
	});
});
