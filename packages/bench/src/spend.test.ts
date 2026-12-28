import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keepRecording } from './e2e/recording.js';
import { createMeter } from './meter.js';
import type { RunRecord } from './record.js';
import {
	capOf,
	criticRoomWarning,
	expectCost,
	openSpendLedger,
	startRefusal,
	type SpendLedger
} from './spend.js';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(path.join(tmpdir(), 'bench-spend-'));
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

const at = (iso: string) => () => new Date(iso);
const open = (run: string, now = at('2026-12-28T10:00:00Z'), lockWaitMs?: number) =>
	openSpendLedger({ run, suites: ['ask'], worlds: ['valdoria'] }, dir, now, lockWaitMs);

/** A call that was billed what was reserved for it. */
const billed = (ledger: SpendLedger, usd: number) => ledger.reserve(usd)(usd);

describe("the day's total", () => {
	it('adds up the runs of one day, and only of that day', () => {
		billed(open('yesterday', at('2026-12-27T23:00:00Z')), 5);
		const first = open('a');
		const second = open('b');
		billed(first, 0.6);
		// A reservation given back in part.
		second.reserve(0.5)(0.3);
		expect(first.today()).toBeCloseTo(0.9);
		expect(first.others()).toBeCloseTo(0.3);
	});

	it('counts a run that is killed, with what it had in flight', async () => {
		const original = globalThis.fetch;
		// Never answered, as for a process that dies while it waits.
		globalThis.fetch = () => new Promise<Response>(() => {});
		const meter = createMeter(() => 'cheap', undefined, {
			limitUsd: () => 1,
			price: () => ({ inputUsd: 0, outputUsd: 1e-5, maxOutputTokens: null }),
			reserve: open('killed').reserve
		});
		const uninstall = meter.install();
		void fetch('https://gateway.test/v4/ai/language-model', {
			method: 'POST',
			body: '{"maxOutputTokens":30000}'
		});
		await new Promise((resolve) => setTimeout(resolve, 10));
		uninstall();
		globalThis.fetch = original;
		expect(open('next').today()).toBeCloseTo(0.3);
	});
});

describe('a reservation billed after midnight', () => {
	it('is given back on its own day, and the bill counts on the day it arrives', () => {
		let now = '2026-12-27T23:59:00Z';
		const run = open('late', () => new Date(now));
		const release = run.reserve(0.75);
		now = '2026-12-28T00:01:00Z';
		release(0.25);
		expect(run.today()).toBeCloseTo(0.25);
		now = '2026-12-27T23:59:59Z';
		expect(open('then', () => new Date(now)).today()).toBeCloseTo(0);
	});
});

describe("another run's reservation of just before midnight", () => {
	it('counts against the new day until its bill lands, and can be waited for', () => {
		let now = '2026-12-27T23:59:59Z';
		const clock = () => new Date(now);
		const first = open('a', clock);
		const release = first.reserve(0.8);
		now = '2026-12-28T00:00:05Z';
		const second = open('b', clock);
		expect(second.others()).toBeCloseTo(0.8);
		expect(second.others(true)).toBeCloseTo(0);
		release(0.7);
		expect(second.others()).toBeCloseTo(0.7);
	});

	it('is a killed run when it is still there later', () => {
		billed(open('earlier', at('2026-12-27T12:00:00Z')), 0.4);
		open('killed', at('2026-12-27T23:59:59Z')).reserve(0.8);
		expect(open('b', at('2026-12-28T00:09:00Z')).others()).toBeCloseTo(0.8);
		expect(open('c', at('2026-12-28T00:11:00Z')).others()).toBeCloseTo(0);
	});
});

describe('a ledger that was hurt', () => {
	const line = (usd: number) => `{"day":"2026-12-28","run":"a","usd":${usd},"held":${usd}}\n`;

	it('refuses a damaged whole line, naming the file and the line', () => {
		const file = path.join(dir, 'spend.jsonl');
		writeFileSync(file, `${line(0.1)}{"day":"2026-12-28",\n${line(0.2)}`);
		const run = open('b');
		expect(() => run.today()).toThrow(`${file}: line 2 is not a spend line`);
		// It goes on refusing: the line is not passed over the second time.
		expect(() => run.today()).toThrow(/line 2/);
	});

	it('counts what a torn last line says whole, and writes on after it', () => {
		const file = path.join(dir, 'spend.jsonl');
		writeFileSync(file, `${line(0.1)}{"day":"2026-12-28","run":"c","usd":0.2,"he`);
		const run = open('b');
		expect(run.today()).toBeCloseTo(0.3);
		billed(run, 0.05);
		expect(open('d').today()).toBeCloseTo(0.35);
		// Cut inside the amount, a reservation whose request never left: nothing to add.
		appendFileSync(file, '{"day":"2026-12-28","run":"c","usd":0.9');
		expect(run.today()).toBeCloseTo(0.35);
		billed(run, 0.05);
		expect(open('e').today()).toBeCloseTo(0.4);
	});
});

describe('two runs side by side', () => {
	const price = () => ({ inputUsd: 0, outputUsd: 1e-5, maxOutputTokens: null });

	it('write one at a time, and cannot both take the last of the day', () => {
		const first = open('a');
		const second = open('b', undefined, 20);
		first.exclusive(() => {
			expect(() => second.exclusive(() => {})).toThrow(/locked/);
			expect(() => second.reserve(0.1)).toThrow(/locked/);
		});
		second.exclusive(() => {});
	});

	it('has the meter look and reserve while nobody else writes', async () => {
		const original = globalThis.fetch;
		globalThis.fetch = async () => new Response('{"providerMetadata":{"gateway":{"cost":"0"}}}');
		let inside = false;
		const seen: boolean[] = [];
		const meter = createMeter(() => 'cheap', undefined, {
			limitUsd: () => (seen.push(inside), 1),
			price,
			exclusive: (fn) => {
				inside = true;
				try {
					return fn();
				} finally {
					inside = false;
				}
			},
			reserve: () => (seen.push(inside), () => {})
		});
		const uninstall = meter.install();
		await call();
		uninstall();
		globalThis.fetch = original;
		expect(seen).toEqual([true, true]);
	});

	/** One run holds 0.8 of the day in flight and a second asks for 0.3. */
	async function besideASibling(siblingWaitMs: number, release: number | null) {
		const original = globalThis.fetch;
		let reached = 0;
		globalThis.fetch = async () => {
			reached++;
			return new Response('{"providerMetadata":{"gateway":{"cost":"0.1"}}}');
		};
		const settle = open('sibling').reserve(0.8);
		const run = open('mine');
		const meter = createMeter(() => 'cheap', undefined, {
			...capOf(run, price, undefined),
			siblingWaitMs
		});
		const uninstall = meter.install();
		if (release !== null) setTimeout(() => settle(0.1), release);
		const status = await call();
		uninstall();
		globalThis.fetch = original;
		return { status, reached, stopped: meter.stopped, today: run.today() };
	}

	it("waits for the other's reservation to settle rather than ending the run", async () => {
		const done = await besideASibling(5_000, 30);
		expect(done).toMatchObject({ status: 200, reached: 1, stopped: false });
		expect(done.today).toBeCloseTo(0.2);
	});

	it('waits only so long for one that never does', async () => {
		const done = await besideASibling(40, null);
		expect(done).toMatchObject({ status: 402, reached: 0, stopped: true });
		expect(done.today).toBeCloseTo(0.8);
	});
});

describe('a script', () => {
	const run = (script: string, args: string[], env: Record<string, string>) =>
		spawnSync(process.execPath, ['--import', 'tsx', script, ...args], {
			cwd: fileURLToPath(new URL('..', import.meta.url)),
			encoding: 'utf8',
			env: {
				...process.env,
				BENCH_STATE_DIR: dir,
				BENCH_APPROVED_USD: '',
				AI_GATEWAY_API_KEY: '',
				AI_GATEWAY_BASE_URL: 'http://127.0.0.1:1',
				DATABASE_URL: '',
				...env
			}
		});

	it('that only replays starts on a spent day, and one that records does not', () => {
		billed(openSpendLedger({ run: 'earlier', suites: [], worlds: [] }, dir), 5);
		const replay = ['--corpus', 'none', '--replay'];
		expect(run('src/e2e/onenote-relations.ts', replay, {}).stderr).toMatch(
			/DATABASE_URL is not set/
		);
		const record = ['--corpus', 'none', '--record'];
		expect(run('src/e2e/onenote-relations.ts', record, {}).stderr).toMatch(/not started/);
	}, 60_000);

	it('leaves the last recording alone when it was cut', () => {
		const file = path.join(dir, 'events.jsonl');
		keepRecording(file, ['{"a":1}'], false);
		keepRecording(file, ['{"b":2}'], true);
		expect(readFileSync(file, 'utf8')).toBe('{"a":1}\n');
	});
});

describe('whether a run may start', () => {
	const run = { expectedUsd: 0.4, budgetUsd: 1.5, approvedUsd: undefined, todayUsd: 0 };

	it('does not above 1 USD without an approval, and does with one', () => {
		expect(startRefusal(run)).toBeNull();
		expect(startRefusal({ ...run, expectedUsd: 1.6 })).toMatch(/--approved-usd/);
		expect(startRefusal({ ...run, expectedUsd: 1.6, approvedUsd: 2 })).toBeNull();
	});

	it('counts what the day has already billed', () => {
		expect(startRefusal({ ...run, todayUsd: 0.7 })).toMatch(/not started/);
		expect(startRefusal({ ...run, expectedUsd: 0, todayUsd: 1.2 })).toMatch(/not started/);
	});

	it('warns when the cap leaves no room to reserve a verdict', () => {
		const part = { suite: 'ask', world: 'valdoria', productUsd: 0.1, setupUsd: 0, from: 'r' };
		const judged = { usd: 0.2, parts: [{ ...part, criticsUsd: 0.1 }], unpriced: [] };
		expect(criticRoomWarning(judged, 0.25, 0.1)).toMatch(/before a verdict/);
		expect(criticRoomWarning(judged, 0.31, 0.1)).toBeNull();
		const unjudged = { usd: 0.1, parts: [{ ...part, criticsUsd: 0 }], unpriced: [] };
		expect(criticRoomWarning(unjudged, 0.1, 0.1)).toBeNull();
	});

	it('takes a run nothing can price as above the limit unless its budget is within it', () => {
		const unknown = { ...run, expectedUsd: undefined };
		expect(startRefusal(unknown)).toMatch(/no record/);
		expect(startRefusal({ ...unknown, budgetUsd: 1 })).toBeNull();
		expect(startRefusal({ ...unknown, budgetUsd: 0.9, todayUsd: 0.5 })).toMatch(/no record/);
	});

	it('is what `bench run` does before it asks for a key', () => {
		billed(openSpendLedger({ run: 'earlier', suites: [], worlds: [] }, dir), 5);
		const bench = (...flags: string[]) =>
			spawnSync(
				process.execPath,
				['--import', 'tsx', 'src/cli.ts', 'run', '--tier', 'smoke', ...flags],
				{
					cwd: fileURLToPath(new URL('..', import.meta.url)),
					encoding: 'utf8',
					// No key and no gateway: a run that got past the gate fails on the key.
					env: {
						...process.env,
						BENCH_STATE_DIR: dir,
						AI_GATEWAY_API_KEY: '',
						AI_GATEWAY_BASE_URL: 'http://127.0.0.1:1'
					}
				}
			);
		const refused = bench();
		expect(refused.stderr).toMatch(/not started/);
		expect(refused.status).toBe(2);
		expect(bench('--approved-usd', '2').stderr).toMatch(/AI_GATEWAY_API_KEY is not set/);
	}, 60_000);
});

async function call(signal?: AbortSignal) {
	const response = await fetch('https://gateway.test/v4/ai/language-model', {
		method: 'POST',
		headers: { 'ai-language-model-id': 'a/one' },
		body: '{"maxOutputTokens":30000}',
		...(signal ? { signal } : {})
	});
	await response.text();
	return response.status;
}

describe('what a run is expected to cost', () => {
	const call = (costUsd: number, scoring = false) => ({
		purpose: 'cheap',
		model: 'a/one',
		inputTokens: 1,
		outputTokens: 1,
		cachedTokens: 0,
		reasoningTokens: 0,
		costUsd,
		uncachedCostUsd: costUsd,
		latencyMs: 1,
		scoring
	});
	const record = (id: string, day: number, over: Partial<RunRecord> = {}): RunRecord => ({
		version: 1,
		id,
		commit: 'abc',
		dirty: false,
		startedAt: `2026-12-${day}T00:00:00.000Z`,
		endedAt: `2026-12-${day}T01:00:00.000Z`,
		tier: 'standard',
		partial: false,
		suites: ['ask'],
		worlds: ['valdoria'],
		models: {},
		corpora: {},
		budgetUsd: 1,
		spentUsd: 0,
		prompts: {},
		narrowed: [],
		cases: [0, 1].map((repeat) => ({
			id: 'c1',
			suite: 'ask',
			world: 'valdoria',
			repeat,
			metrics: {},
			calls: [call(0.1), call(0.2, true)],
			error: null
		})),
		setup: [{ suite: 'ask', world: 'valdoria', calls: [call(0.05)] }],
		findings: [],
		...over
	});
	const plan = [{ suite: 'ask', world: 'valdoria', repeats: 2, cases: null }];

	it('is the product, the critics and the preparation of the last records', () => {
		const stopped = record('stopped', 26, { partial: true });
		const smoke = record('smoke', 27, { tier: 'smoke' });
		const estimate = expectCost([record('whole', 25), stopped, smoke], 'standard', plan);
		expect(estimate.parts).toEqual([
			{
				suite: 'ask',
				world: 'valdoria',
				productUsd: 0.2,
				criticsUsd: 0.4,
				setupUsd: 0.05,
				from: 'whole'
			}
		]);
		expect(estimate.usd).toBeCloseTo(0.65);
	});

	it('takes nothing from a record of a few cases asked for by name', () => {
		const two = (id: string, day: number, names: string[], narrowed: string[]) => {
			const one = record(id, day, { narrowed });
			const cases = names.flatMap((name) => one.cases.map((c) => ({ ...c, id: name })));
			return { ...one, cases };
		};
		const whole = two('whole', 20, ['c1', 'c2'], []);
		// `--world` narrows the suite and keeps every case of its world; `--case` does not.
		const oneWorld = two('one-world', 21, ['c1', 'c2'], ['ask']);
		const byName = [22, 23, 24].map((day) => two(`by-name-${day}`, day, ['c1'], ['ask']));
		const records = [whole, oneWorld, ...byName];
		expect(expectCost(records, 'standard', plan).parts[0]!.from).toMatch(/whole|one-world/);
		expect(expectCost(records, 'standard', plan).parts[0]!.productUsd).toBeCloseTo(0.4);
		const asked = [{ ...plan[0]!, cases: ['c1'] }];
		expect(expectCost(records, 'standard', asked).parts[0]!.from).toMatch(/by-name/);
	});

	it('is unknown when a part has no record', () => {
		const estimate = expectCost([record('whole', 25)], 'standard', [
			...plan,
			{ suite: 'edit', world: 'valdoria', repeats: 1, cases: null }
		]);
		expect(estimate.usd).toBeUndefined();
		expect(estimate.unpriced).toEqual(['edit/valdoria']);
	});
});
