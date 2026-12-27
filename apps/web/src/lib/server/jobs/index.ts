// Public surface of `#lib/server/jobs/index.ts`: the durable background trigger for SPEC.md
// §5.1/§5.2 (propagation and audit "on save, debounced, in the background", now backed by
// Postgres rather than one process's memory - issue #115). A route that writes a
// human-authored `revision` calls `scheduleCanonSaveJob`; a route that creates or rewrites an
// entity without one calls `scheduleEntityIndexJob` (issue #703), which runs the index engine
// and cannot run the other two. Nothing else needs the poller, the store, or the engine
// wiring directly. The index backfill of issue #709 has no route at all: it is a loop inside
// the same worker, triggered on a timer, so nothing outside this directory calls it.
export {
	createCanonSaveJobQueue,
	scheduleCanonSaveJob,
	scheduleEntityIndexJob,
	scheduleIndexAfterAccept,
	scheduleReadingPass,
	startCanonSaveJobWorker,
	type JobQueueOptions,
	type CanonSaveJobQueueOptions,
	type CanonSaveJobInput,
	type CanonSaveJobQueue,
	type CanonSaveJobResult,
	type EngineOutcome,
	type EntityIndexJobInput,
	type IndexOutcome,
	type ReadingPassInput,
	type ReadingOutcome,
	type UniverseIndexBackfillRow
} from './canon-save.js';

export { DurableJobPoller, type DurableQueueHandlers, type DurableQueueOptions } from './queue.js';

export {
	createPreparationRunner,
	requestPreparation,
	runPreparationJob,
	type PreparationRunnerOptions
} from './preparation.js';
export { startPreparationWorker } from './preparation-worker.js';
export { createRulesIndexer, startRulesIndexer } from './rules-index.js';
