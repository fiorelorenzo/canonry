/**
 * What bench runs may spend, beyond the meter's own cap (`meter.ts`): the total of the day
 * across every checkout of this machine, what a run is expected to cost from the records of the
 * ones before it, and whether it may start (LOR-2088).
 */
import {
	appendFileSync,
	closeSync,
	mkdirSync,
	openSync,
	readSync,
	statSync,
	truncateSync
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadEnv } from './env.js';
import { createMeter, type PriceOf, type SpendCap } from './meter.js';
import { loadCatalogue, type Catalogue } from './models/catalogue.js';
import type { RunRecord, Tier } from './record.js';

/** What the runs of one day may bill in all without somebody approving more. */
export const DAY_LIMIT_USD = 1;

/** Outside the repository: worktrees come and go, and the day's total is the machine's. */
export function stateDir(env: NodeJS.ProcessEnv = process.env): string {
	return (
		env.BENCH_STATE_DIR ||
		path.join(env.XDG_STATE_HOME || path.join(homedir(), '.local', 'state'), 'canonry-bench')
	);
}

export interface SpendLedger {
	file: string;
	/** Records a reservation of this run; the function returned swaps it for what was billed,
	 * given back on the day it was reserved and billed on the day the bill arrives. */
	reserve(usd: number): (billedUsd: number) => void;
	/** Everything of today (UTC), this run included. */
	today(): number;
	/** Today without this run; with `settledOnly`, without what other runs hold reserved too. */
	others(settledOnly?: boolean): number;
	/** Runs `fn` while no other process writes the ledger. */
	exclusive<T>(fn: () => T): T;
}

interface Line {
	day: string;
	run: string;
	/** What the line adds to the day's total. */
	usd: number;
	/** The part of it that is a reservation, or gives one back. */
	held?: number | undefined;
}

function parsed(line: string): Line | undefined {
	try {
		const { day, run, usd, held } = JSON.parse(line) as Partial<Line>;
		return typeof day === 'string' &&
			typeof run === 'string' &&
			Number.isFinite(usd) &&
			(held === undefined || Number.isFinite(held))
			? { day, run, usd: usd as number, held }
			: undefined;
	} catch {
		return undefined;
	}
}

/**
 * What a last line with no newline counts for: a kill cut its write short. A reservation is
 * written before its request leaves, so half of one was never sent, and a bill cut short leaves
 * its reservation counted; an amount that is whole and positive is taken all the same.
 */
function torn(text: string, today: string): Line | undefined {
	const whole = parsed(text);
	if (whole) return whole;
	const usd = Number(/"usd":([0-9.e+-]+)[,}]/.exec(text)?.[1]);
	const day = /"day":"(\d{4}-\d\d-\d\d)"/.exec(text)?.[1] ?? today;
	return usd > 0 ? { day, run: 'torn', usd } : undefined;
}

/** How long a write waits for another process's. */
const LOCK_WAIT_MS = 10_000;
/** How long after midnight what others still hold of the day before counts, longer than the
 * slowest recorded call: later than that it is a killed run's. */
const CARRY_MS = 10 * 60_000;

/**
 * One file for the machine, one line per change, appended as it happens: a run that is killed
 * has already written what it paid and what it had in flight. Ids and amounts only. Writers take
 * turns on a lock of the operating system's (an SQLite write transaction on a file beside it),
 * which a process that dies lets go of.
 */
export function openSpendLedger(
	entry: { run: string; suites: readonly string[]; worlds: readonly string[] },
	dir = stateDir(),
	now: () => Date = () => new Date(),
	lockWaitMs = LOCK_WAIT_MS
): SpendLedger {
	const file = path.join(dir, 'spend.jsonl');
	mkdirSync(dir, { recursive: true });
	const lock = new DatabaseSync(path.join(dir, 'spend.lock'), { timeout: lockWaitMs });
	const day = () => now().toISOString().slice(0, 10);
	/** Per day: everything and this run's part, and the same of the reservations in it. */
	const totals = new Map<string, { all: number; own: number; held: number; ownHeld: number }>();
	const none = { all: 0, own: 0, held: 0, ownHeld: 0 };
	let offset = 0;
	let linesRead = 0;
	let depth = 0;
	let described = false;

	function exclusive<T>(fn: () => T): T {
		if (depth > 0) return fn();
		lock.exec('BEGIN IMMEDIATE');
		depth++;
		try {
			return fn();
		} finally {
			depth--;
			lock.exec('COMMIT');
		}
	}

	function bytesAfter(from: number): Buffer {
		let size: number;
		try {
			size = statSync(file).size;
		} catch {
			return Buffer.alloc(0);
		}
		const bytes = Buffer.alloc(Math.max(0, size - from));
		if (bytes.length > 0) {
			const fd = openSync(file, 'r');
			try {
				readSync(fd, bytes, 0, bytes.length, from);
			} finally {
				closeSync(fd);
			}
		}
		return bytes;
	}

	/** Takes in what was appended since the last time, whole lines only, and returns the rest. */
	function read(): string {
		const bytes = bytesAfter(offset);
		const end = bytes.lastIndexOf('\n') + 1;
		const lines = bytes
			.toString('utf8', 0, end)
			.split('\n')
			.slice(0, -1)
			.map((text, at) => {
				const line = parsed(text);
				if (line) return line;
				throw new Error(
					`${file}: line ${linesRead + at + 1} is not a spend line. It is not read as zero: ` +
						'mend or remove it, then run again.'
				);
			});
		offset += end;
		linesRead += lines.length;
		for (const line of lines) {
			const total = totals.get(line.day) ?? { ...none };
			const held = line.held ?? 0;
			total.all += line.usd;
			total.held += held;
			if (line.run === entry.run) {
				total.own += line.usd;
				total.ownHeld += held;
			}
			totals.set(line.day, total);
		}
		return bytes.toString('utf8', end);
	}

	function append(lines: Line[]): void {
		exclusive(() => {
			// Nobody else is writing, so a line with no newline is what a kill left: without this
			// the next one would be joined to it.
			const tail = read();
			if (tail !== '') {
				truncateSync(file, offset);
				const kept = torn(tail, day());
				if (kept) appendFileSync(file, `${JSON.stringify(kept)}\n`);
			}
			const about = described ? {} : { suites: entry.suites, worlds: entry.worlds };
			described = true;
			appendFileSync(
				file,
				lines.map((line, at) => `${JSON.stringify({ ...line, ...(at ? {} : about) })}\n`).join('')
			);
		});
	}

	const total = () => {
		const tail = read();
		const today = day();
		const sum = totals.get(today) ?? none;
		const cut = tail === '' ? undefined : torn(tail, today);
		return cut?.day === today ? { ...sum, all: sum.all + cut.usd } : sum;
	};

	return {
		file,
		exclusive,
		reserve(usd) {
			const reservedOn = day();
			append([{ day: reservedOn, run: entry.run, usd, held: usd }]);
			return (billedUsd) => {
				const today = day();
				const run = entry.run;
				append(
					today === reservedOn
						? [{ day: today, run, usd: billedUsd - usd, held: -usd }]
						: [
								{ day: today, run, usd: billedUsd },
								{ day: reservedOn, run, usd: -usd, held: -usd }
							]
				);
			};
		},
		today: () => total().all,
		others(settledOnly = false) {
			const { all, own, held, ownHeld } = total();
			if (settledOnly) return all - own - (held - ownHeld);
			// A reservation of just before midnight sits on yesterday until its bill lands today.
			const time = now().getTime();
			const before =
				time % 86_400_000 < CARRY_MS
					? totals.get(new Date(time - 86_400_000).toISOString().slice(0, 10))
					: undefined;
			return all - own + (before ? Math.max(0, before.held - before.ownHeld) : 0);
		}
	};
}

/** The meter's cap from the day's ledger: `budgetUsd` and, without an approval, what the other
 * runs of the day leave of the limit. */
export function capOf(
	ledger: SpendLedger,
	price: PriceOf,
	approvedUsd: number | undefined,
	budgetUsd = Infinity
): SpendCap {
	return {
		limitUsd: (siblingsSettled) =>
			Math.min(
				budgetUsd,
				approvedUsd ?? Math.max(0, DAY_LIMIT_USD - ledger.others(siblingsSettled))
			),
		price,
		exclusive: ledger.exclusive,
		reserve: ledger.reserve
	};
}

export interface Planned {
	suite: string;
	world: string;
	/** How often each case would run. */
	repeats: number;
	/** The cases asked for by name, or null for all of the tier's. */
	cases: readonly string[] | null;
}

export interface Priced {
	suite: string;
	world: string;
	productUsd: number;
	criticsUsd: number;
	setupUsd: number;
	from: string;
}

export interface Estimate {
	/** Undefined when a part of the plan has no record: the whole cannot be priced. */
	usd: number | undefined;
	parts: Priced[];
	unpriced: string[];
}

/** Records looked at, newest first: the dearest of them, so one run of a few cases does not
 * pass for the price of all. */
const LOOKED_AT = 3;

/** What these suites on these worlds cost the last times they ran at this tier. */
export function expectCost(
	records: readonly RunRecord[],
	tier: Tier,
	plan: readonly Planned[]
): Estimate {
	const newest = records
		.filter((r) => r.tier === tier)
		.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
	const parts: Priced[] = [];
	const unpriced: string[] = [];
	for (const item of plan) {
		const of = (run: RunRecord) =>
			run.cases.filter((c) => c.suite === item.suite && c.world === item.world && !c.cut);
		// A record of a few cases asked for by name (`--case`) says nothing of the whole: it is
		// narrowed and holds fewer of them than the fullest one. `--world` narrows too, and keeps
		// every case of its worlds.
		const whole = newest.reduce(
			(most, run) => Math.max(most, new Set(of(run).map((c) => c.id)).size),
			0
		);
		const found: Priced[] = [];
		for (const run of newest) {
			if (found.length === LOOKED_AT) break;
			const last = run.cases.at(-1);
			// Of a run that stopped early, the world it stopped on is not all there.
			if (run.partial && last?.suite === item.suite && last.world === item.world) continue;
			const all = of(run);
			const byName =
				run.narrowed.includes(item.suite) && new Set(all.map((c) => c.id)).size < whole;
			if (item.cases === null && byName) continue;
			const cases = all.filter((c) => item.cases === null || item.cases.includes(c.id));
			if (cases.length === 0) continue;
			const repeats = new Set(cases.map((c) => c.repeat)).size;
			let product = 0;
			let critics = 0;
			for (const call of cases.flatMap((c) => c.calls)) {
				if (call.scoring) critics += call.costUsd;
				else product += call.costUsd;
			}
			const setup = run.setup
				.filter((s) => s.suite === item.suite && s.world === item.world)
				.flatMap((s) => s.calls)
				.reduce((sum, call) => sum + call.costUsd, 0);
			found.push({
				suite: item.suite,
				world: item.world,
				productUsd: (product / repeats) * item.repeats,
				criticsUsd: (critics / repeats) * item.repeats,
				setupUsd: setup,
				from: run.id
			});
		}
		const [dearest] = found.sort((a, b) => totalOf(b) - totalOf(a));
		if (dearest) parts.push(dearest);
		else unpriced.push(`${item.suite}/${item.world}`);
	}
	return {
		usd: unpriced.length > 0 ? undefined : parts.reduce((sum, p) => sum + totalOf(p), 0),
		parts,
		unpriced
	};
}

export const totalOf = (part: Priced) => part.productUsd + part.criticsUsd + part.setupUsd;

export function describeEstimate(estimate: Estimate): string {
	const lines = estimate.parts.map(
		(p) =>
			`  ${p.suite}/${p.world}  ${totalOf(p).toFixed(3)} USD (product ${p.productUsd.toFixed(3)}, ` +
			`critics ${p.criticsUsd.toFixed(3)}, preparation ${p.setupUsd.toFixed(3)}), as ${p.from}`
	);
	if (estimate.unpriced.length > 0)
		lines.push(`  no record to price: ${estimate.unpriced.join(', ')}`);
	return [
		estimate.usd === undefined
			? 'expected cost unknown:'
			: `expected about ${estimate.usd.toFixed(2)} USD:`,
		...lines
	].join('\n');
}

/** A warning, or null: a run with critics can pay for the product's calls and be cut before a
 * verdict, which reserves far more than it bills. */
export function criticRoomWarning(
	estimate: Estimate,
	capUsd: number,
	reservationUsd: number
): string | null {
	if (estimate.usd === undefined || !estimate.parts.some((p) => p.criticsUsd > 0)) return null;
	return capUsd < estimate.usd + reservationUsd
		? `the cap of ${capUsd.toFixed(2)} USD is under the expected ${estimate.usd.toFixed(2)} plus one ` +
				`verdict's reservation of ${reservationUsd.toFixed(2)}: the run may be cut before a verdict`
		: null;
}

/** Why a run may not start, or null. An approval is a ceiling of its own, and the meter holds it. */
export function startRefusal(run: {
	expectedUsd: number | undefined;
	budgetUsd: number;
	approvedUsd: number | undefined;
	todayUsd: number;
}): string | null {
	if (run.approvedUsd !== undefined) return null;
	const left = DAY_LIMIT_USD - run.todayUsd;
	const today = `${run.todayUsd.toFixed(2)} USD billed today, ${DAY_LIMIT_USD} a day without approval`;
	const ask = 'Once the spend is approved, pass it as --approved-usd <usd>.';
	if (left <= 0) return `not started: ${today}. ${ask}`;
	if (run.expectedUsd === undefined) {
		return run.budgetUsd <= left
			? null
			: `not started: there is no record to price this run from, and its budget of ${run.budgetUsd} USD ` +
					`is above the ${left.toFixed(2)} left (${today}). Set --budget at or below that, or: ${ask}`;
	}
	return run.expectedUsd <= left
		? null
		: `not started: expected ${run.expectedUsd.toFixed(2)} USD, above the ${left.toFixed(2)} left ` +
				`(${today}). ${ask}`;
}

/** The meter's price list from the gateway's catalogue. */
export function ceilingPrice(catalogue: Catalogue): PriceOf {
	const bySlug = new Map(catalogue.models.map((m) => [m.id, m]));
	return (slug, inputTokens) => {
		const model = bySlug.get(slug);
		const tier = model?.tiers.findLast((t) => t.min <= inputTokens);
		return tier && { ...tier, maxOutputTokens: model!.maxOutputTokens };
	};
}

export function approvedUsd(value: string | undefined): number | undefined {
	if (value === undefined || value === '') return undefined;
	const usd = Number(value);
	if (!Number.isFinite(usd) || usd <= 0) throw new Error('the approved spend is a number of USD');
	return usd;
}

/** The catalogue, without which a request can only be guessed at: with a key that can spend,
 * that is no way to start. Without one nothing is sent, and there is nothing to price. */
async function scriptPrices(): Promise<PriceOf> {
	try {
		const catalogue = await loadCatalogue();
		if (catalogue.models.length === 0) throw new Error('it names no model');
		return ceilingPrice(catalogue);
	} catch (error) {
		if (!process.env.AI_GATEWAY_API_KEY) return () => undefined;
		throw new Error(
			'not started: the gateway catalogue could not be read, so no request can be priced ' +
				`(${error instanceof Error ? error.message : String(error)})`,
			{ cause: error }
		);
	}
}

/**
 * The same cap for a script that does not go through the engine: it may bill what is left of the
 * day's limit, or `BENCH_APPROVED_USD`, and its spend joins the day's total. Call it before the
 * first request; `stopped` says a request was refused and what follows is not a measurement.
 * A `free` run is one that expects to send nothing (a replay): it starts on a spent day too, and
 * anything it does send is refused there.
 */
export async function capScript(
	label: string,
	{ free = false } = {}
): Promise<{ readonly stopped: boolean }> {
	loadEnv();
	const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
	const ledger = openSpendLedger({
		run: `${label}-${stamp}-${process.pid}`,
		suites: [label],
		worlds: []
	});
	const approved = approvedUsd(process.env.BENCH_APPROVED_USD);
	const today = ledger.today();
	if (!free && approved === undefined && today >= DAY_LIMIT_USD) {
		throw new Error(
			`not started: ${today.toFixed(2)} USD billed today, ${DAY_LIMIT_USD} a day without ` +
				'approval. Once the spend is approved, set BENCH_APPROVED_USD.'
		);
	}
	const meter = createMeter(
		() => 'other',
		undefined,
		capOf(ledger, await scriptPrices(), approved)
	);
	meter.install();
	const cap = approved ?? Math.max(0, DAY_LIMIT_USD - today);
	console.log(`cap ${cap.toFixed(2)} USD (today so far ${today.toFixed(2)} USD)`);
	process.on('exit', () => {
		console.log(
			`billed ${meter.spentUsd.toFixed(4)} USD, today ${ledger.today().toFixed(2)} USD` +
				(meter.stopped
					? '. CUT at the budget: what was not sent is missing, so this is no measurement.'
					: '')
		);
		if (meter.stopped) process.exitCode = 2;
	});
	return meter;
}
