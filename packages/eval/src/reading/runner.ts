import type {
	EvalReading,
	ReadingCaseScore,
	ReadingDetector,
	ReadingReport,
	ReadingWorld
} from './types.js';

function key(reading: EvalReading): string {
	return [reading.subject, reading.predicate, reading.object, reading.sentence].join('\u0000');
}

/**
 * Scores a detector against every case of every world. A case passes when exactly the expected
 * claims are read, each from the expected sentence, and exactly the expected names are asked about:
 * a claim the text does not state is counted however many stated ones were found, since a reading
 * applies with no accept.
 */
export async function runReadingEval(
	worlds: readonly ReadingWorld[],
	detector: ReadingDetector
): Promise<ReadingReport> {
	const cases: ReadingCaseScore[] = [];
	const passed = { en: { passed: 0, total: 0 }, it: { passed: 0, total: 0 } };
	for (const world of worlds) {
		for (const entry of world.cases) {
			const detected = await detector({ world, entry });
			const read = new Set(detected.readings.map(key));
			const expected = new Set(entry.expect.map(key));
			const score: ReadingCaseScore = {
				worldId: world.id,
				caseId: entry.id,
				locale: entry.locale,
				missed: entry.expect.filter((r) => !read.has(key(r))),
				extra: detected.readings.filter((r) => !expected.has(key(r))),
				draftsMissed: entry.drafts.filter((name) => !detected.drafts.includes(name)),
				draftsExtra: detected.drafts.filter((name) => !entry.drafts.includes(name))
			};
			cases.push(score);
			passed[entry.locale].total++;
			if (
				score.missed.length +
					score.extra.length +
					score.draftsMissed.length +
					score.draftsExtra.length ===
				0
			) {
				passed[entry.locale].passed++;
			}
		}
	}
	return { cases, passed };
}
