/**
 * Reading precision and flag recall per language (LOR-1310), on the nine reading worlds of
 * `@canonry/eval`: the three sample worlds in English, in Italian and written in both.
 *
 *   DATABASE_URL=... AI_GATEWAY_API_KEY=... pnpm --filter @canonry/bench reading-locales
 *
 * The database's name ends in `_bench` or `_e2e`: the run writes a user and, with `--model`, a
 * model row.
 *
 * It runs the product's own reading pass with the `cheap` model of that database's
 * `model_config`, one call for each of the cases, and the rules over what was read. Only a real
 * model can say these numbers: with a scripted one, `packages/copilot`'s reading eval holds what
 * the code does with an answer, and nothing about what a model answers.
 *
 * `--model provider/id` puts that model in the database's `cheap` row first.
 *
 * The sentences of `reading-holdout.ts` run after them and are reported apart.
 */
import { createLanguageModel } from '@canonry/ai';
import { pipelineReadingDetector } from '@canonry/copilot';
import { closeDb, createDb } from '@canonry/db';
import { formatReadingReport, readingWorlds, runReadingEval } from '@canonry/eval';
import { loadEnv, requireEnv } from './env.js';
import { benchFixture } from './fixture.js';
import { loadCatalogue } from './models/catalogue.js';
import { setActiveModel } from './models/factory.js';
import { holdoutNameWorlds, holdoutOwnershipWorlds, holdoutWorlds } from './reading-holdout.js';

loadEnv();
requireEnv('AI_GATEWAY_API_KEY');
const url = requireEnv('DATABASE_URL');
if (!/(_bench|_e2e)$/.test(new URL(url).pathname)) {
	throw new Error('point DATABASE_URL at a database whose name ends in _bench or _e2e');
}
const db = createDb(url);
try {
	const { userId } = await benchFixture(db);
	const flag = process.argv.indexOf('--model');
	if (flag !== -1)
		await setActiveModel(db, 'cheap', process.argv[flag + 1]!, await loadCatalogue());
	const detector = pipelineReadingDetector({
		db,
		userId,
		modelFactory: () => (resolved) => createLanguageModel(resolved.provider, resolved.modelId),
		gateway: (model) => model
	});
	for (const [title, worlds] of [
		['eval', readingWorlds],
		['held out', holdoutWorlds],
		['held out, names', holdoutNameWorlds],
		['held out, ownership', holdoutOwnershipWorlds]
	] as const) {
		const report = await runReadingEval(worlds, detector);
		console.log(`\n== ${title}`);
		console.log(formatReadingReport(report));
		for (const c of report.cases) {
			const wrong = c.missed.length + c.extra.length + c.draftsMissed.length + c.draftsExtra.length;
			if (wrong === 0 && c.error === undefined) continue;
			console.log(`\n${c.worldId}/${c.caseId}`);
			if (c.error !== undefined) console.log(`  failed: ${c.error}`);
			for (const r of c.missed) console.log(`  missed ${r.subject} ${r.predicate} ${r.object}`);
			for (const r of c.extra) console.log(`  extra  ${r.subject} ${r.predicate} ${r.object}`);
			for (const name of c.draftsMissed) console.log(`  missed new name ${name}`);
			for (const name of c.draftsExtra) console.log(`  extra  new name ${name}`);
		}
	}
} finally {
	await closeDb(db);
}
