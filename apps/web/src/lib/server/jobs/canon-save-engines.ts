/**
 * The four engines a canon-save job runs (`canon-save.ts`, which has the whole story): the
 * propagation plan, the audit, the reading and the index. Each answers its own outcome and
 * never throws, so a failure in one never blocks another.
 */
import type { Locale } from '@canonry/lang';
import { AiDisabledError, planPropagation, readEntry, runAudit } from '@canonry/copilot';
import type { GatewayWrapper, ModelFactory } from '@canonry/copilot';
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import {
	createGatewayEmbedder,
	deleteEntityLoreChunks,
	entityNeighbours,
	heuristicExtractor,
	indexEntity,
	resolveOwnCanonCollection,
	type EmbeddingModelFactory,
	type EntityNeighbour
} from '@canonry/indexing';
import type { QdrantClient } from '@canonry/vector';
import { matchTextFor, oneLineSummary } from '@canonry/import';
import { entityIndexTargetById, propagationCapForUniverse, type Db } from '@canonry/db';
import { entitiesSkippedForNoEmbeddingModel } from './store.js';
import type { EngineOutcome, IndexOutcome, ReadingOutcome } from './store.js';

export interface EngineRunInput {
	db: Db;
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
	universeId: string;
	entityId: string;
	entityName: string;
	userId: string;
	oldBody: string;
	newBody: string;
	triggerRevisionId: string | null;
	/** SPEC.md §17: the language the propagation and audit speech comes back in, captured from
	 * the request that scheduled this rather than resolved when it runs, because negotiation
	 * reads a cookie and a header the worker will never see. */
	locale: Locale;
}

/** Every failure that happens *inside* an actual model call already logs through
 * `@canonry/ai`'s own logger, from inside `withQuota` - every call `planPropagation` and
 * `runAudit` make goes through it (ranking.ts, diffs.ts, audit.ts). That logger is not
 * part of `@canonry/ai`'s public surface (by design: it whitelists exactly the metadata
 * fields SPEC 6.5 allows a log line to carry), so this file cannot call it directly, and
 * does not need to - it already fired before this ever sees the error. What this function
 * covers is the other half: a failure with nobody upstream logging it at all (the
 * candidate graph failing to load, a `resolveModel` miss before any model call happens),
 * plus turning *every* failure into a job-level record a human can actually find, since a
 * console line from deep inside `@canonry/ai` says nothing about which entity's save
 * produced it. */
function logEngineFailure(
	err: unknown,
	universeId: string,
	entityId: string,
	engine: 'propagate.plan' | 'audit.flag' | 'index.entity' | 'reading.extract'
): { errorName: string; message: string } {
	const errorName = err instanceof Error ? err.name : 'UnknownError';
	const message = err instanceof Error ? err.message : String(err);
	console.error(
		JSON.stringify({
			event: 'canon_save_job_failed',
			engine,
			universeId,
			entityId,
			errorName,
			message
		})
	);
	return { errorName, message };
}

function describeEngineFailure(
	err: unknown,
	universeId: string,
	entityId: string,
	engine: 'propagate.plan' | 'audit.flag'
): EngineOutcome {
	if (err instanceof AiDisabledError) return { status: 'ai-disabled' };
	return { status: 'error', ...logEngineFailure(err, universeId, entityId, engine) };
}

/** Decision C3 amendment: reads the universe's own `propagation_cap` before planning,
 * rather than letting `planPropagation` fall back to its own default - a job here
 * always knows which universe it is running for, so there is no excuse for the GM's
 * setting not to apply. Null (no limit) passes straight through; `planPropagation`
 * is what decides that means no truncation. */
export async function runPropagationEngine(
	input: EngineRunInput,
	neighbours?: () => Promise<EntityNeighbour[]>
): Promise<EngineOutcome> {
	try {
		const cap = await propagationCapForUniverse(input.db, input.universeId);
		const result = await planPropagation({
			db: input.db,
			userId: input.userId,
			universeId: input.universeId,
			editedEntityId: input.entityId,
			editedEntityName: input.entityName,
			oldBody: input.oldBody,
			newBody: input.newBody,
			triggerRevisionId: input.triggerRevisionId,
			locale: input.locale,
			modelFactory: input.modelFactory,
			gateway: input.gateway,
			cap,
			...(neighbours ? { neighbours } : {})
		});
		return result ? { status: 'ok', planId: result.plan.id } : { status: 'no-change' };
	} catch (err) {
		return describeEngineFailure(err, input.universeId, input.entityId, 'propagate.plan');
	}
}

/** How long a plan waits for its neighbours, the index engine's write included. The
 * embedding calls of the LOR-1320 measurement answered in under 3 seconds. */
const NEIGHBOUR_TIMEOUT_MS = 10_000;

/** LOR-1320: the entries nearest the saved one, searched with the vector the index engine
 * writes for it. None when the index wrote nothing, or the search failed or took too long, so
 * a hung index cannot hold the plan. */
export function neighbourLookup(
	input: EngineRunInput,
	vectorClient: QdrantClient,
	indexing: Promise<IndexOutcome>,
	timeoutMs = NEIGHBOUR_TIMEOUT_MS
): () => Promise<EntityNeighbour[]> {
	const search = async () => {
		if ((await indexing).status !== 'ok') return [];
		const model = await resolveModel(input.db, 'embedding');
		const { collectionName, dataSourceId } = await resolveOwnCanonCollection(
			input.db,
			input.universeId,
			model
		);
		return entityNeighbours(
			{ vectorClient },
			{ collectionName, dataSourceId, universeId: input.universeId, entityId: input.entityId },
			model
		);
	};
	return async () => {
		const late = Promise.withResolvers<never>();
		const timer = setTimeout(
			() => late.reject(new Error(`no answer within ${timeoutMs}ms`)),
			timeoutMs
		);
		try {
			return await Promise.race([search(), late.promise]);
		} catch (err) {
			console.warn(
				JSON.stringify({
					event: 'canon_save_job_neighbours_skipped',
					universeId: input.universeId,
					entityId: input.entityId,
					message: err instanceof Error ? err.message : String(err)
				})
			);
			return [];
		} finally {
			clearTimeout(timer);
		}
	};
}

export async function runAuditEngine(input: EngineRunInput): Promise<EngineOutcome> {
	try {
		const result = await runAudit({
			db: input.db,
			userId: input.userId,
			universeId: input.universeId,
			editedEntityId: input.entityId,
			oldBody: input.oldBody,
			newBody: input.newBody,
			locale: input.locale,
			modelFactory: input.modelFactory,
			gateway: input.gateway
		});
		return result.plan ? { status: 'ok', planId: result.plan.id } : { status: 'no-change' };
	} catch (err) {
		return describeEngineFailure(err, input.universeId, input.entityId, 'audit.flag');
	}
}

/** LOR-1299: reads the entry's unread sentences into claims. Only for a job that names a saved
 * revision (`triggerRevisionId`): a human save, or the re-read of an entry after the GM confirmed
 * a name it mentions. An accept's own index job, an import and a backfill name none. It reads the
 * entry as it is when it runs, not the row's bodies, so a later save makes this one `stale`
 * rather than wrong. */
export async function runReadingEngine(input: EngineRunInput): Promise<ReadingOutcome> {
	if (input.triggerRevisionId === null) return { status: 'no-change' };
	try {
		return await readEntry({
			db: input.db,
			userId: input.userId,
			universeId: input.universeId,
			entityId: input.entityId,
			locale: input.locale,
			modelFactory: input.modelFactory,
			gateway: input.gateway
		});
	} catch (err) {
		return {
			status: 'error',
			...logEngineFailure(err, input.universeId, input.entityId, 'reading.extract')
		};
	}
}

/** Issue #164: the third engine a save's job runs - chunk/extract/embed/upsert of the
 * entity's own body into its universe's own-canon lore collection, deleting its stale
 * points first. Rides the same debounced, durable, per-(universe, entity) worker
 * propagation and audit already use, which is the obvious place for it: it already runs
 * off every human save, off the request/response cycle, with a lease that retries a
 * crashed run - so a slow or failed embed here can never make the save itself slow or
 * fail, because this worker only ever starts after the save's own transaction and HTTP
 * response have already finished.
 *
 * Never gated on `aiEnabled`, unlike propagation and audit: embedding for search is
 * reading infrastructure, not generation - the same reasoning `@canonry/copilot`'s
 * `searchIndexed` (Ask's own indexed-retrieval layer) already follows, since it runs
 * unconditionally, before that file's `aiEnabled` check exists at all. Guardrail 4 is
 * about the AI that writes canon, not about whether a homebrew world can find its own
 * canon again. `heuristicExtractor` (no model call) does the chunk metadata pass, so the
 * embedding call is the only thing here that touches the gateway - charged at zero
 * credits through `operation_price`'s existing `index.embed` row (issue #164's own note:
 * "charging for indexing a save would tax the act of saving").
 *
 * Reads the entity rather than the job row, since issue #703. The row's `old_body`/`new_body`
 * exist so propagation and audit see the burst they were scheduled for; indexing has no
 * business with a diff, its job is to make the collection agree with what the entry now says,
 * and the name, the aliases and the type it also has to embed were never on that row at all.
 * The `oldBody === newBody` short-circuit this used to open with went with it: it saved one
 * embedding call on a save that changed nothing, and it silently indexed nothing at all for a
 * job scheduled by anything other than an editor save (`scheduleEntityIndexJob`, whose rows
 * carry no bodies by construction).
 *
 * An entity that has been deleted since the job was scheduled is `no-change`. A universe with
 * no `embedding` row in `model_config` is `no-embedding-model`, which is a status of its own
 * and a log line carrying how many entities of that universe it has now happened to, because
 * the old behaviour (report `no-change`, index nothing, never revisit) is a whole world
 * quietly missing from retrieval with nothing anywhere saying so. Anything else that goes
 * wrong - the gateway down, a missing credential, a dimension mismatch - is caught here and
 * recorded as `error`, never rethrown: the `Promise.all` below can never let an embedding
 * failure take propagation or audit down with it, and a job whose only trouble was indexing
 * still completes `done`. */
export async function runIndexEngine(
	input: EngineRunInput,
	deps: { vectorClient: QdrantClient; embeddingModelFactory: EmbeddingModelFactory }
): Promise<IndexOutcome> {
	try {
		const target = await entityIndexTargetById(input.db, input.entityId);
		if (!target) return { status: 'no-change' };

		let embeddingModel;
		try {
			embeddingModel = await resolveModel(input.db, 'embedding');
		} catch (err) {
			if (!(err instanceof ModelNotConfiguredError)) throw err;
			const entities = await entitiesSkippedForNoEmbeddingModel(
				input.db,
				input.universeId,
				input.entityId
			);
			console.warn(
				JSON.stringify({
					event: 'canon_save_job_index_skipped',
					reason: 'no-embedding-model',
					universeId: input.universeId,
					entityId: input.entityId,
					// The number that turns one skipped entry into a statement about the universe:
					// nothing re-indexes what was skipped when an `embedding` row does appear later
					// (issue #709), so this is how many entries stay unfindable until somebody edits
					// each one by hand.
					entitiesSkippedInUniverse: entities
				})
			);
			return { status: 'no-embedding-model' };
		}
		const { collectionName, vectorSize, dataSourceId } = await resolveOwnCanonCollection(
			input.db,
			input.universeId,
			embeddingModel
		);
		const embedder = createGatewayEmbedder({
			db: input.db,
			model: { ...embeddingModel, model: deps.embeddingModelFactory(embeddingModel) },
			userId: input.userId,
			universeId: input.universeId,
			operation: 'index.embed'
		});
		const result = await indexEntity(
			{ db: input.db, vectorClient: deps.vectorClient, extractor: heuristicExtractor, embedder },
			{
				dataSourceId,
				universeId: input.universeId,
				entityId: target.id,
				entityName: target.name,
				body: target.body,
				entityType: target.type,
				// The merge engine's own definition of "how one side of a match reads", so the
				// entity-level point's vector is comparable to what `bandedSimilarity` embeds
				// rather than merely similar in spirit. Same shape `job-runner.ts` builds for an
				// already-imported candidate: name and aliases, then its type and the first line
				// of its body, and no source sentence, because an entity has no source text kept
				// anywhere to quote.
				entityMatchText: matchTextFor({
					name: target.name,
					aliases: target.aliases,
					context: {
						type: target.type,
						summary: oneLineSummary(target.body),
						sourceSentence: null
					}
				}),
				collectionName,
				vectorSize
			}
		);
		// Deleted while it was being embedded (LOR-1319): what was just written goes again.
		if (!(await entityIndexTargetById(input.db, input.entityId))) {
			await deleteEntityLoreChunks(
				{ vectorClient: deps.vectorClient },
				{ collectionName, universeId: input.universeId, dataSourceId, entityId: input.entityId }
			);
			return { status: 'no-change' };
		}
		return {
			status: 'ok',
			chunkCount: result.chunkCount,
			entityPointWritten: result.entityPointWritten
		};
	} catch (err) {
		return {
			status: 'error',
			...logEngineFailure(err, input.universeId, input.entityId, 'index.entity')
		};
	}
}
