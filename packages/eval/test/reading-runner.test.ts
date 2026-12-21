import { describe, expect, it } from 'vitest';
import { readingWorlds } from '../src/reading/corpus/index.js';
import { runReadingEval } from '../src/reading/runner.js';
import type { ReadingDetector } from '../src/reading/types.js';

const gold: ReadingDetector = ({ entry }) => ({ readings: entry.expect, drafts: entry.drafts });

describe('the reading eval', () => {
	it('quotes every expected sentence exactly as its case writes it, in both languages', () => {
		for (const world of readingWorlds) {
			for (const entry of world.cases) {
				for (const reading of entry.expect) expect(entry.body).toContain(reading.sentence);
				for (const name of entry.drafts) expect(entry.body).toContain(name);
			}
			expect(new Set(world.cases.map((c) => c.locale))).toEqual(new Set(['en', 'it']));
		}
	});

	it('passes a detector that reads exactly what is stated', async () => {
		const report = await runReadingEval(readingWorlds, gold);
		expect(report.passed.en).toEqual({ passed: 3, total: 3 });
		expect(report.passed.it).toEqual({ passed: 3, total: 3 });
	});

	it('fails a case for a claim the text does not state, and for a claim read from another sentence', async () => {
		const report = await runReadingEval(readingWorlds, (input) => ({
			readings: [
				...input.entry.expect.map((r) => ({ ...r, sentence: input.entry.body })),
				...(input.entry.expect.length === 0
					? [{ subject: 'a', predicate: 'ally_of', object: 'b', sentence: input.entry.body }]
					: [])
			],
			drafts: input.entry.drafts
		}));
		expect(report.passed.en.passed).toBe(0);
		expect(report.passed.it.passed).toBe(0);
		const denied = report.cases.find((c) => c.caseId === 'the-house-is-no-ally-en')!;
		expect(denied.extra).toHaveLength(1);
	});
});
