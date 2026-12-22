import { entriesNamed, fenceSafeSentences, nameKey } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { SHIPPED_CONSTRAINT_PREDICATES } from '../src/constraints/predicates.js';
import { readingWorlds } from '../src/reading/corpus/index.js';
import { formatReadingReport, runReadingEval } from '../src/reading/runner.js';
import type { ReadingDetector, ReadingWorld } from '../src/reading/types.js';

const gold: ReadingDetector = ({ entry }) => ({ readings: entry.expect, drafts: entry.drafts });

const ARTICLE = /^(the |il |lo |la |i |gli |le |l')/;

/** Whether a sentence says an entry by one of its names, a leading article aside. */
function says(sentence: string, world: ReadingWorld, name: string): boolean {
	const entry = world.entities.find((e) => e.name === name)!;
	return [entry.name, ...(entry.aliases ?? [])].some((n) =>
		nameKey(sentence).includes(nameKey(n).replace(ARTICLE, ''))
	);
}

describe('the reading corpus', () => {
	it('has the three worlds in English, in Italian and written in both', () => {
		expect(readingWorlds.map((w) => [w.id, w.locale])).toEqual(
			['valdoria-reach', 'brackwater-mire', 'thornwick-college'].flatMap((id) => [
				[id, 'en'],
				[`${id}-it`, 'it'],
				[`${id}-mixed`, 'mixed']
			])
		);
	});

	// What the reading pass holds a model's answer to (LOR-1299): a corpus that asked for more
	// could not be passed by any model.
	it('asks only for claims the reading pass can write from the text', () => {
		for (const world of readingWorlds) {
			const entries = world.entities.map((e) => ({
				...e,
				aliases: (e.aliases ?? []).map((text) => ({ text, language: null }))
			}));
			for (const entry of world.cases) {
				const where = `${world.id}/${entry.id}`;
				const self = world.entities.find((e) => e.slug === entry.entry)!;
				const sentences = fenceSafeSentences(entry.body);
				for (const reading of entry.expect) {
					expect(sentences, where).toContain(reading.sentence);
					const predicate = SHIPPED_CONSTRAINT_PREDICATES.find((p) => p.key === reading.predicate)!;
					const subject = world.entities.find((e) => e.name === reading.subject)!;
					expect(predicate.allowedFrom, where).toContain(subject.kind);
					if (subject.name !== self.name) {
						expect(says(reading.sentence, world, subject.name), where).toBe(true);
					}
					if (predicate.objectKind === 'literal') {
						expect(reading.sentence, where).toContain(reading.object);
					} else {
						const object = world.entities.find((e) => e.name === reading.object)!;
						expect(predicate.allowedTo, where).toContain(object.kind);
						if (object.name !== self.name) {
							expect(says(reading.sentence, world, object.name), where).toBe(true);
						}
					}
				}
				for (const name of entry.drafts) {
					expect(entry.body, where).toContain(name);
					expect(entriesNamed(entries, name), where).toEqual([]);
				}
			}
			for (const contradiction of world.contradictions) {
				for (const id of contradiction.cases) {
					expect(world.cases.map((c) => c.id)).toContain(id);
				}
			}
		}
	});
});

describe('runReadingEval', () => {
	it('gets every claim and every flag from a detector that reads exactly what is stated', async () => {
		const report = await runReadingEval(readingWorlds, gold);
		expect(report.contradictions.filter((c) => c.missed.length + c.extra.length > 0)).toEqual([]);
		for (const totals of Object.values(report.locales)) {
			expect(totals.passed).toBe(totals.cases);
			expect(totals.correct).toBe(totals.read);
			expect(totals.flagsFound).toBe(totals.flagsExpected);
			expect(totals.flagsExpected).toBeGreaterThan(0);
		}
	});

	it('counts a claim the text does not state against precision and the flags it costs or adds', async () => {
		const [world] = readingWorlds;
		const report = await runReadingEval([world!], ({ entry }) => ({
			// Reads the rumour as fact and misses the death it disagrees with.
			readings:
				entry.id === 'status-second'
					? [
							{
								subject: 'Aldric Vane',
								predicate: 'status',
								object: 'retired',
								sentence: entry.body
							}
						]
					: entry.expect,
			drafts: entry.drafts
		}));
		const totals = report.locales.en;
		expect(totals.correct).toBe(totals.read - 1);
		expect(totals.flagsExtra).toBe(1);
		expect(report.contradictions.find((c) => c.extra.length > 0)?.id).toBe(
			'hearsay-raises-nothing'
		);
		expect(formatReadingReport(report)).toMatch(/valdoria-reach\s+6\/7/);
	});

	it('takes a new name with or without its article, as the resolver matches names', async () => {
		const [world] = readingWorlds;
		const report = await runReadingEval([world!], ({ entry }) => ({
			readings: entry.expect,
			drafts: entry.drafts.map((name) => `the ${name}`)
		}));
		expect(world!.cases.some((c) => c.drafts.length > 0)).toBe(true);
		expect(report.locales.en.passed).toBe(report.locales.en.cases);
	});

	it('reports a case the detector failed on and scores the rest', async () => {
		const [world] = readingWorlds;
		const report = await runReadingEval([world!], ({ entry }) => {
			if (entry.id === 'status-second') throw new Error('gateway down');
			return { readings: entry.expect, drafts: entry.drafts };
		});
		const totals = report.locales.en;
		expect([totals.cases, totals.passed, totals.failed]).toEqual([
			world!.cases.length - 1,
			world!.cases.length - 1,
			1
		]);
		expect(totals.correct).toBe(totals.expected);
		expect(report.cases.filter((c) => c.error).map((c) => c.error)).toEqual(['gateway down']);
		expect(report.contradictions.map((c) => c.id)).not.toContain('hearsay-raises-nothing');
	});
});
