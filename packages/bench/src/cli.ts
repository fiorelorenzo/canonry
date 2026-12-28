/**
 * `pnpm bench <command>`, from the repository root. `docs/bench.md` says how to read it.
 * Exit code 0 when all is well, 1 on a regression or a corpus that fails its check, 2 when the
 * command could not do its job.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { CURRENCIES, REASONING_LEVELS, toEur } from '@canonry/ai';
import { eq } from '@canonry/db';
import { modelConfig } from '@canonry/db/schema';
import type { ModelPurpose } from '@canonry/db/schema';
import { z } from 'zod';
import { openBenchDatabase } from './bench-db.js';
import {
	checkCorpora,
	checkFailed,
	corporaRoot,
	corpusDigest,
	extractCorpus,
	fetchCorpora,
	readManifest,
	type CorpusStatus
} from './corpora.js';
import { comparableBaselines, comparableRun, compare, LIMITS, type Comparable } from './compare.js';
import { CRITIC_MAX_OUTPUT_TOKENS, CRITICS } from './critics.js';
import { caseId, dbLedger, planOf, runSuites, type EngineResult } from './engine.js';
import { dataDir, loadEnv, packageRoot, repoRoot, requireEnv } from './env.js';
import { checkLabels, countLabels, labelsFile, readLabels, writePages } from './labels.js';
import { benchFixture } from './fixture.js';
import { createMeter, purposeFrom, UNPRICED_CALL_USD, type CacheSaving } from './meter.js';
import { loadCatalogue } from './models/catalogue.js';
import { assertCreditAvailable } from './models/credits.js';
import {
	benchModelFactory,
	identityGateway,
	parseModelSpec,
	setActiveModel
} from './models/factory.js';
import {
	acceptRun,
	baselineSchema,
	combineRuns,
	finishedWorlds,
	RECORD_VERSION,
	runSchema,
	TIERS,
	type RunRecord,
	type Tier
} from './record.js';
import { gateOutput } from './output.js';
import { corpusPages } from './pages.js';
import { comparisonReport, runReport } from './report.js';
import {
	approvedUsd,
	capOf,
	ceilingPrice,
	criticRoomWarning,
	DAY_LIMIT_USD,
	describeEstimate,
	expectCost,
	openSpendLedger,
	startRefusal
} from './spend.js';
import { SUITES, suitesNamed } from './suites/index.js';
import { WORLDS, worldById } from './worlds.js';

const runsDir = path.join(dataDir, 'runs');
const baselinesDir = path.join(packageRoot, 'baselines');

const BUDGET_USD: Record<Tier, number> = { smoke: 0.25, standard: 1.5, full: 6 };
const REPEATS: Record<Tier, number> = { smoke: 1, standard: 2, full: 3 };
const PURPOSES: readonly string[] = ['cheap', 'premium', 'multimodal', 'embedding', 'import'];

const HELP = `pnpm bench <command>

  run       run suites and record what they did, cost and took
  compare   a run against the accepted baseline, or against another run
  accept    make a run the baseline
  report    print what a run recorded
  corpora   check or fetch the corpora of corpora.json

pnpm bench <command> --help for its flags.`;

const USAGE: Record<string, string> = {
	run: `pnpm bench run [--tier smoke|standard|full] [--suite a,b] [--world a,b]
                 [--case id,id] [--model purpose=provider/model[@level]]... [--budget usd] [--repeat n]
                 [--approved-usd usd] [--keep-db]

  --tier     smoke (default): each suite on its first world, once. standard: every world,
             twice. full: everything, three times.
  --suite    ${SUITES.map((s) => s.id).join(', ')} (default: all)
  --world    ${WORLDS.map((w) => w.id).join(', ')} (default: the tier's)
  --case     only these cases, out of all of the full tier (behaviour/long)
  --model    put a model under a purpose (${PURPOSES.join(', ')}) for this run;
             @level sets its reasoning level (${REASONING_LEVELS.join(', ')})
  --budget   a hard stop in USD billed (smoke ${BUDGET_USD.smoke}, standard ${BUDGET_USD.standard}, full ${BUDGET_USD.full}): no request
             leaves that could pass it, and a case cut there is not scored
  --approved-usd  the spend somebody approved, and the run's ceiling. Without it a run is not
             started when what it is expected to cost, from the records of the ones before,
             takes the day's total past ${DAY_LIMIT_USD} USD
  --repeat   times each case runs
  --keep-db  keep the run's database to look at, and print its name

Answers, drafts and readings of public worlds are written under packages/bench/.data/answers/<run>/.

Needs AI_GATEWAY_API_KEY (vera secret run canonry-env -- pnpm bench run) and the dev Postgres
(pnpm db:up). BENCH_DATABASE_URL, a name ending in _bench, replaces the run's own database.`,
	compare: `pnpm bench compare <run> [<other run>] [--cost-limit percent] [--latency-limit percent]

  <run> is a run id or a path. Without <other run> the reference is the committed baseline of
  the run's tier. Exit code 1 on a regression, 2 when the two cannot be compared, or when a
  partial run has cases that could not be.`,
	accept: `pnpm bench accept <run>... --why "..." [--world a,b] [--known <suite>:<invariant>=LOR-<n>]

  Several runs of one committed code, models and digests are taken as one. --world keeps only
  those worlds, each of which the run has to have finished, so a run that stopped at its budget
  still gives the baseline of what it completed.

  Writes packages/bench/baselines/<tier>.<suite>.json for every suite of the run: ids, counts,
  metrics and digests. Refused: a partial run, a failed case, a false invariant, and a run of
  part of a tier that cannot be merged (another commit, other models or digests, no baseline).
  --known names an invariant that fails because of a defect with a card: the baseline records
  it and compare does not count it. One that never fails in the run is refused.
  Commit the files.`,
	report: `pnpm bench report <run>`,
	corpora: `pnpm bench corpora check|fetch|pages <id>|labels <id>

  check   verifies every corpus on disk against its digest
  fetch   downloads the public ones that are not there, over https, verified before use
  pages   writes a corpus's pages as text to <corpora>/<id>/pages, for whoever labels it
  labels  checks <corpora>/<id>/labels.json against those pages and prints counts; a private
          corpus's problems go to <corpora>/<id>/label-problems.txt, not the terminal

They live under ~/corpora, or under CANONRY_CORPORA.`
};

/** pnpm runs the script inside packages/bench; paths are read from where it was typed. */
const typedIn = () => process.env.INIT_CWD ?? repoRoot;

function loadRun(name: string): RunRecord {
	const given = path.resolve(typedIn(), name);
	const file = existsSync(given)
		? given
		: path.join(runsDir, `${name.replace(/\.json$/, '')}.json`);
	return runSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

const baselineFile = (tier: Tier, suite: string) =>
	path.join(baselinesDir, `${tier}.${suite}.json`);

const readBaseline = (file: string) => baselineSchema.parse(JSON.parse(readFileSync(file, 'utf8')));

const git = (...args: string[]) =>
	execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();

function isTier(value: string): value is Tier {
	const tiers: readonly string[] = TIERS;
	return tiers.includes(value);
}

function isPurpose(value: string): value is ModelPurpose {
	return PURPOSES.includes(value);
}

function positive(value: string | undefined, otherwise: number, flag: string): number {
	if (value === undefined) return otherwise;
	const number = Number(value);
	if (!Number.isFinite(number) || number <= 0) throw new Error(`${flag} needs a positive number`);
	return number;
}

const priceSchema = z.object({
	currency: z.enum(CURRENCIES).optional(),
	pricePerInputMTok: z.number().optional(),
	pricePerCachedInputMTok: z.number().optional(),
	reasoning: z.string().optional()
});

/** The cache discount from `model_config`'s own prices. A model no purpose names gives none. */
function cacheSavingFrom(active: ReadonlyArray<{ slug: string; prices: unknown }>): CacheSaving {
	return (model, cachedTokens) => {
		const prices = priceSchema.safeParse(active.find((row) => row.slug === model)?.prices).data;
		if (prices?.pricePerCachedInputMTok === undefined) return 0;
		const perMTok = (prices.pricePerInputMTok ?? 0) - prices.pricePerCachedInputMTok;
		const inUsd = prices.currency === 'USD' ? perMTok : perMTok / toEur(1, 'USD');
		return (cachedTokens * inUsd) / 1_000_000;
	};
}

const list = (value: string | undefined) => value?.split(',').filter(Boolean) ?? [];

/** The run records of every worktree of the repository: each keeps its own. */
function recordedRuns(): RunRecord[] {
	return git('worktree', 'list', '--porcelain')
		.split('\n')
		.filter((line) => line.startsWith('worktree '))
		.map((line) => path.join(line.slice('worktree '.length), path.relative(repoRoot, runsDir)))
		.filter((dir) => existsSync(dir))
		.flatMap((dir) =>
			readdirSync(dir)
				.filter((file) => file.endsWith('.json'))
				.flatMap((file) => {
					try {
						const record = runSchema.safeParse(
							JSON.parse(readFileSync(path.join(dir, file), 'utf8'))
						);
						return record.success ? [record.data] : [];
					} catch {
						// Being written right now.
						return [];
					}
				})
		);
}

async function run(argv: string[]): Promise<number> {
	const { values } = parseArgs({
		args: argv,
		options: {
			tier: { type: 'string', default: 'smoke' },
			suite: { type: 'string' },
			world: { type: 'string' },
			case: { type: 'string' },
			model: { type: 'string', multiple: true },
			budget: { type: 'string' },
			'approved-usd': { type: 'string' },
			repeat: { type: 'string' },
			'keep-db': { type: 'boolean', default: false }
		}
	});
	const tier = values.tier;
	if (!isTier(tier)) throw new Error(`--tier is one of ${TIERS.join(', ')}`);
	const approved = approvedUsd(values['approved-usd']);
	const budgetUsd = positive(values.budget, approved ?? BUDGET_USD[tier], '--budget');
	const repeats = Math.ceil(positive(values.repeat, REPEATS[tier], '--repeat'));
	const suites = suitesNamed(list(values.suite));
	const worlds = list(values.world).map((id) => worldById(id).id);
	const models = (values.model ?? []).map((flag) => {
		const [purpose, spec] = flag.split('=');
		if (!purpose || !isPurpose(purpose) || !spec?.includes('/')) {
			throw new Error(
				`--model is purpose=provider/model[@level], with one of ${PURPOSES.join(', ')}`
			);
		}
		parseModelSpec(spec);
		return { purpose, spec };
	});

	const commit = git('rev-parse', 'HEAD');
	const startedAt = new Date().toISOString();
	const id = `${startedAt.replace(/[-:]/g, '').replace(/\.\d+/, '')}-${tier}-${commit.slice(0, 8)}-${process.pid}`;

	// Before anything that costs: what this is expected to cost, and whether it may start.
	const asked = list(values.case);
	const { plan } = planOf(suites, tier, worlds, asked);
	const estimate = expectCost(
		recordedRuns(),
		tier,
		plan.map(({ suite, world }) => ({
			suite: suite.id,
			world: world.id,
			repeats: Math.min(repeats, suite.maxRepeats ?? repeats),
			cases:
				asked.length === 0 ? null : asked.flatMap((c) => [c, caseId(suite.id, world, { id: c })])
		}))
	);
	const ledger = openSpendLedger({
		run: id,
		suites: suites.map((s) => s.id),
		worlds: [...new Set(plan.map((p) => p.world.id))]
	});
	const before = ledger.today();
	console.log(`billed today (UTC) before this run: ${before.toFixed(2)} USD (${ledger.file})`);
	console.log(describeEstimate(estimate));
	const refused = startRefusal({
		expectedUsd: estimate.usd,
		budgetUsd,
		approvedUsd: approved,
		todayUsd: before
	});
	if (refused !== null) throw new Error(refused);
	// Without an approval, other runs of the day take from what this one may bill.
	const startLimit = Math.min(budgetUsd, approved ?? Math.max(0, DAY_LIMIT_USD - ledger.others()));
	if ((estimate.usd ?? 0) > startLimit) {
		console.log(`expected above the cap of ${startLimit.toFixed(2)} USD: the run will be cut`);
	}

	loadEnv();
	requireEnv('AI_GATEWAY_API_KEY');
	const balance = await assertCreditAvailable();
	const dirty = git('status', '--porcelain') !== '';
	const bench = await openBenchDatabase({ keep: values['keep-db'] });
	// Anything the product reads from the environment has to find the bench's database.
	process.env.DATABASE_URL = bench.url;
	let uninstall: (() => void) | undefined;
	const output = gateOutput();
	// A fatal error is written by Node itself, past the gate: only its name is safe to print.
	const fatal = (error: unknown) => {
		output.say(`fatal: ${error instanceof Error ? error.name : 'Error'}`);
		process.exit(2);
	};
	process.on('uncaughtException', fatal);
	process.on('unhandledRejection', fatal);
	try {
		const { db } = bench;
		const { userId } = await benchFixture(db);
		const catalogue = await loadCatalogue();
		for (const { purpose, spec } of models) await setActiveModel(db, purpose, spec, catalogue);
		const active = (await db.select().from(modelConfig).where(eq(modelConfig.active, true))).map(
			(row) => ({
				purpose: row.purpose,
				slug: row.modelId.includes('/') ? row.modelId : `${row.provider}/${row.modelId}`,
				prices: row.params
			})
		);
		// A level the product would drop must not be recorded as measured.
		for (const row of active) {
			const { reasoning } = priceSchema.safeParse(row.prices).data ?? {};
			if (reasoning !== undefined) parseModelSpec(`${row.slug}@${reasoning}`);
		}
		/** A model as the record names it: its level is part of what was measured. */
		const named = (a: (typeof active)[number]) => {
			const { reasoning } = priceSchema.safeParse(a.prices).data ?? {};
			return reasoning ? `${a.slug}@${reasoning}` : a.slug;
		};
		const price = ceilingPrice(catalogue);
		// The first critic is the dearer to reserve, and it is asked first.
		const rates = price(CRITICS[0], 0);
		const warning = criticRoomWarning(
			estimate,
			startLimit,
			rates ? CRITIC_MAX_OUTPUT_TOKENS * rates.outputUsd : UNPRICED_CALL_USD
		);
		if (warning !== null) output.say(warning);
		const meter = createMeter(
			purposeFrom(active),
			cacheSavingFrom(active),
			capOf(ledger, price, approved, budgetUsd)
		);
		uninstall = meter.install();
		const corpusDirs = new Map<string, string>();
		output.say(
			`${tier}: ${suites.map((s) => s.id).join(', ')}, budget ${startLimit.toFixed(2)} USD ` +
				`(gateway balance ${balance.balanceUsd.toFixed(2)} USD)`
		);

		const file = path.join(runsDir, `${id}.json`);
		mkdirSync(runsDir, { recursive: true });
		/** The record as it stands, written after every case too: a run that is killed keeps
		 * what it paid for, marked partial. */
		const write = (result: EngineResult) => {
			const record: RunRecord = runSchema.parse({
				version: RECORD_VERSION,
				id,
				commit,
				dirty,
				startedAt,
				endedAt: new Date().toISOString(),
				tier,
				budgetUsd: startLimit,
				spentUsd: meter.spentUsd,
				models: Object.fromEntries(active.map((a) => [a.purpose, named(a)])),
				critics: [...CRITICS],
				prompts: meter.prompts(),
				...result
			});
			writeFileSync(file, JSON.stringify(record, null, '\t'));
			return record;
		};

		const result = await runSuites({
			suites,
			tier,
			worlds,
			onlyCases: asked,
			repeats,
			budgetUsd: startLimit,
			meter,
			ledger: dbLedger(db),
			context: {
				db,
				userId,
				modelFactory: benchModelFactory,
				gateway: identityGateway,
				dataDir,
				corpusDir(id) {
					const dir = corpusDirs.get(id) ?? extractCorpus(id);
					corpusDirs.set(id, dir);
					return dir;
				},
				scoring: meter.scoring
			},
			corpusDigest,
			enter: (world) => output.mute(world.private),
			onCase(done, kept, soFar) {
				write({ ...soFar, partial: true });
				if (kept.length > 0) {
					const answers = path.join(
						dataDir,
						'answers',
						id,
						done.suite,
						done.world,
						`${done.id}.${done.repeat + 1}.json`
					);
					mkdirSync(path.dirname(answers), { recursive: true });
					writeFileSync(answers, JSON.stringify(kept, null, '\t'));
				}
				output.say(
					`${done.suite}/${done.world}/${done.id} #${done.repeat + 1}  ` +
						`${done.cut ? 'CUT' : done.error === null ? 'ok' : 'FAILED'}  ${Number(done.metrics.costUsd).toFixed(5)} USD  ` +
						`${done.metrics.latencyMs} ms  (${meter.spentUsd.toFixed(4)} so far)`
				);
			}
		});

		const record = write(result);
		output.say(`\n${runReport(record)}\n\nrecorded as ${record.id} (${file})`);
		output.say(`billed today (UTC) after this run: ${ledger.today().toFixed(2)} USD`);
		if (values['keep-db']) output.say(`database kept: ${bench.name}`);
		return 0;
	} finally {
		uninstall?.();
		await bench.close();
		output.restore();
		process.off('uncaughtException', fatal);
		process.off('unhandledRejection', fatal);
	}
}

function compareRuns(argv: string[]): number {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: { 'cost-limit': { type: 'string' }, 'latency-limit': { type: 'string' } }
	});
	const [name, other] = positionals;
	if (!name) throw new Error('compare needs a run; see --help');
	const candidate = loadRun(name);
	let reference: Comparable;
	if (other) {
		reference = comparableRun(loadRun(other));
	} else {
		const files = candidate.suites
			.map((suite) => baselineFile(candidate.tier, suite))
			.filter((file) => existsSync(file));
		reference = comparableBaselines(files.map(readBaseline));
		const without = candidate.suites.filter((s) => !reference.suites.includes(s));
		if (without.length > 0) console.log(`No baseline for: ${without.join(', ')}`);
	}
	if (candidate.partial) console.log(`${candidate.id} is partial.`);
	const comparison = compare(
		reference,
		comparableRun(candidate),
		Object.fromEntries(SUITES.map((s) => [s.id, s.metrics])),
		{
			...LIMITS,
			costPercent: positive(values['cost-limit'], LIMITS.costPercent, '--cost-limit'),
			latencyPercent: positive(values['latency-limit'], LIMITS.latencyPercent, '--latency-limit')
		}
	);
	console.log(
		comparisonReport(comparison, {
			reference: other ? reference.id : `the accepted baseline (${reference.id})`,
			candidate: candidate.id
		})
	);
	if (comparison.regressions.length > 0) return 1;
	// Nothing regressed in what was compared, which is not all of it.
	return comparison.notRun.length > 0 ? 2 : 0;
}

function accept(argv: string[]): number {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: {
			why: { type: 'string' },
			world: { type: 'string' },
			known: { type: 'string', multiple: true }
		}
	});
	if (positionals.length === 0 || !values.why) {
		throw new Error('accept needs a run and --why "..."; see --help');
	}
	const worlds = list(values.world);
	const parts = positionals.map((name) => {
		const run = loadRun(name);
		return worlds.length > 0 ? finishedWorlds(run, worlds) : run;
	});
	// One whole run keeps its own `narrowed`, so a narrowed one is still merged with care.
	const pieced = parts.length > 1 || worlds.length > 0;
	const record = pieced ? combineRuns(parts) : parts[0]!;
	const known = (values.known ?? []).map((given) => {
		const parsed = /^(\w+):(\w+)=(LOR-\d+)$/.exec(given);
		if (!parsed) throw new Error(`--known is <suite>:<invariant>=LOR-<n>, not ${given}`);
		const [, suite = '', metric = '', card = ''] = parsed;
		if (!record.suites.includes(suite)) throw new Error(`${record.id} has no suite ${suite}`);
		if (suitesNamed([suite])[0]!.metrics[metric]?.kind !== 'invariant') {
			throw new Error(`${metric} is no invariant of ${suite}`);
		}
		return { suite, metric, card };
	});
	// Built first, so a refused run writes nothing.
	const accepted = record.suites
		.filter((suite) => record.cases.some((c) => c.suite === suite))
		.map((suite) => {
			const { metrics } = suitesNamed([suite])[0]!;
			const invariants = Object.keys(metrics).filter((m) => metrics[m]!.kind === 'invariant');
			const file = baselineFile(record.tier, suite);
			const existing =
				(pieced || record.narrowed.includes(suite)) && existsSync(file) ? readBaseline(file) : null;
			const named = known
				.filter((k) => k.suite === suite)
				.map(({ metric, card }) => ({ metric, card }));
			const baseline = acceptRun(record, suite, values.why!, invariants, existing, named, pieced);
			return { suite, baseline };
		});
	mkdirSync(baselinesDir, { recursive: true });
	for (const { suite, baseline } of accepted) {
		const file = baselineFile(record.tier, suite);
		writeFileSync(file, `${JSON.stringify(baseline, null, '\t')}\n`);
		console.log(`accepted ${record.id} for ${suite}: ${path.relative(repoRoot, file)}`);
	}
	return 0;
}

function printCorpora(statuses: CorpusStatus[]): number {
	for (const s of statuses)
		console.log(`${s.state.padEnd(10)} ${s.entry.id.padEnd(22)} ${s.detail}`);
	return checkFailed(statuses) ? 1 : 0;
}

async function corpora(argv: string[]): Promise<number> {
	if (argv[0] === 'check') return printCorpora(checkCorpora());
	if (argv[0] === 'fetch') return printCorpora(await fetchCorpora());
	const [what, id] = argv;
	if (what === 'pages' && id) {
		console.log(await writePages(id));
		return 0;
	}
	if (what === 'labels' && id) {
		const labels = readLabels(id);
		if (!labels) throw new Error(`there is no ${labelsFile(id)}`);
		const problems = checkLabels(labels, await corpusPages(id));
		// A problem quotes a name or a page title, so a private corpus's go to a file next to it
		// and only their number to the terminal, which may be an agent's transcript.
		if (readManifest().corpora.find((e) => e.id === id)?.visibility !== 'public') {
			const file = path.join(corporaRoot(), id, 'label-problems.txt');
			writeFileSync(file, problems.map((p) => `${p}\n`).join(''));
			console.log(`problems   ${problems.length}, listed in ${file}`);
		} else {
			for (const problem of problems) console.log(problem);
		}
		console.log(countLabels(labels));
		return problems.length === 0 ? 0 : 1;
	}
	throw new Error('corpora check, fetch, pages <id> or labels <id>; see --help');
}

async function main(argv: string[]): Promise<number> {
	const [command, ...rest] = argv;
	if (command === undefined || command === '--help' || command === '-h' || command === 'help') {
		console.log(HELP);
		return 0;
	}
	const usage = USAGE[command];
	if (usage === undefined) throw new Error(`no command ${command}\n\n${HELP}`);
	if (rest.includes('--help') || rest.includes('-h')) {
		console.log(usage);
		return 0;
	}
	switch (command) {
		case 'run':
			return run(rest);
		case 'compare':
			return compareRuns(rest);
		case 'accept':
			return accept(rest);
		case 'report':
			if (!rest[0]) throw new Error('report needs a run; see --help');
			console.log(runReport(loadRun(rest[0])));
			return 0;
		default:
			return corpora(rest);
	}
}

process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
	console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
	return 2;
});
