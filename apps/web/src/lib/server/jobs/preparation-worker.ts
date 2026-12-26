import { identityGateway, modelFactory } from '#lib/server/copilot.js';
import { db } from '#lib/server/db.ts';
import { createPreparationRunner } from './preparation.js';

let runner: ReturnType<typeof createPreparationRunner> | undefined;

/** Starts this process's preparation runner, once. Never under vitest, for the reason
 * `startCanonSaveJobWorker` gives. */
export function startPreparationWorker(): void {
	if (process.env.VITEST || runner) return;
	runner = createPreparationRunner({ db: db(), modelFactory, gateway: identityGateway });
	runner.start();
}
