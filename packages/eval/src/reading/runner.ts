import { entriesNamed } from '@canonry/lang';
import { canonDetector } from '../constraints/detector.js';
import { labelsMatch } from '../constraints/labels.js';
import { SHIPPED_CONSTRAINT_PREDICATES } from '../constraints/predicates.js';
import type { ConstraintClaimSpec, ExpectedFlag } from '../constraints/types.js';
import type {
	EvalReading,
	DetectedReading,
	ReadingDetector,
	ReadingReport,
	ReadingTotals,
	ReadingWorld
} from './types.js';

const VALUE_PREDICATES = new Set(
	SHIPPED_CONSTRAINT_PREDICATES.filter((p) => p.objectKind === 'literal').map((p) => p.key)
);

function key(reading: EvalReading): string {
	return [reading.subject, reading.predicate, reading.object, reading.sentence].join('\u0000');
}

function sameFlag(a: ExpectedFlag, b: ExpectedFlag): boolean {
	return a.rule === b.rule && a.about === b.about && labelsMatch(a.claims, b.claims);
}

/** Whether two writings are one name as the resolver matches them, a leading article aside. */
const sameName = (a: string, b: string) => entriesNamed([{ name: a, aliases: [] }], b).length > 0;

const empty = (): ReadingTotals => ({
	passed: 0,
	cases: 0,
	failed: 0,
	read: 0,
	correct: 0,
	expected: 0,
	flagsExpected: 0,
	flagsFound: 0,
	flagsExtra: 0
});

function add(into: ReadingTotals, more: ReadingTotals): void {
	for (const count of Object.keys(into) as (keyof ReadingTotals)[]) into[count] += more[count];
}

/** What the rules raise over what was read, which is where a reading's mistake shows twice. */
async function flagsOver(
	world: ReadingWorld,
	readings: readonly EvalReading[]
): Promise<ExpectedFlag[]> {
	const slugOf = (name: string) => world.entities.find((e) => e.name === name)?.slug;
	const claims = readings.flatMap((reading): ConstraintClaimSpec[] => {
		const subject = slugOf(reading.subject);
		const value = VALUE_PREDICATES.has(reading.predicate);
		const object = value ? undefined : slugOf(reading.object);
		if (!subject || (!value && !object)) return [];
		return [
			{
				subject,
				predicate: reading.predicate,
				source: 'reading',
				...(object !== undefined ? { object } : { value: reading.object })
			}
		];
	});
	return canonDetector({ world: { ...world, claims: [], cases: [] }, claims });
}

/**
 * Scores a detector against every case of every world, per world and per language. A case passes
 * when exactly the expected claims are read, each from the expected sentence, and exactly the
 * expected names are asked about: a claim the text does not state is counted however many stated
 * ones were found, since a reading applies with no accept. A contradiction is scored by what the
 * rules raise over the claims the detector read from its cases.
 */
export async function runReadingEval(
	worlds: readonly ReadingWorld[],
	detector: ReadingDetector
): Promise<ReadingReport> {
	const report: ReadingReport = {
		cases: [],
		contradictions: [],
		locales: { en: empty(), it: empty(), mixed: empty() },
		worlds: []
	};
	for (const world of worlds) {
		const totals = empty();
		const readOf = new Map<string, EvalReading[]>();
		for (const entry of world.cases) {
			let detected: DetectedReading;
			try {
				detected = await detector({ world, entry });
			} catch (err) {
				totals.failed++;
				report.cases.push({
					worldId: world.id,
					caseId: entry.id,
					locale: world.locale,
					missed: [],
					extra: [],
					draftsMissed: [],
					draftsExtra: [],
					error: err instanceof Error ? err.message : String(err)
				});
				continue;
			}
			readOf.set(entry.id, detected.readings);
			const read = new Set(detected.readings.map(key));
			const expected = new Set(entry.expect.map(key));
			const score = {
				worldId: world.id,
				caseId: entry.id,
				locale: world.locale,
				missed: entry.expect.filter((r) => !read.has(key(r))),
				extra: detected.readings.filter((r) => !expected.has(key(r))),
				draftsMissed: entry.drafts.filter(
					(name) => !detected.drafts.some((said) => sameName(name, said))
				),
				draftsExtra: detected.drafts.filter(
					(said) => !entry.drafts.some((name) => sameName(name, said))
				)
			};
			report.cases.push(score);
			const wrong =
				score.missed.length +
				score.extra.length +
				score.draftsMissed.length +
				score.draftsExtra.length;
			totals.cases++;
			if (wrong === 0) totals.passed++;
			totals.read += read.size;
			totals.correct += read.size - score.extra.length;
			totals.expected += expected.size;
		}
		for (const contradiction of world.contradictions) {
			// Flags over half of what a contradiction needs would score the failed call.
			if (!contradiction.cases.every((id) => readOf.has(id))) continue;
			const raised = await flagsOver(
				world,
				contradiction.cases.flatMap((id) => readOf.get(id)!)
			);
			const missed = contradiction.expect.filter((e) => !raised.some((r) => sameFlag(e, r)));
			const extra = raised.filter((r) => !contradiction.expect.some((e) => sameFlag(e, r)));
			report.contradictions.push({
				worldId: world.id,
				id: contradiction.id,
				locale: world.locale,
				missed,
				extra
			});
			totals.flagsExpected += contradiction.expect.length;
			totals.flagsFound += contradiction.expect.length - missed.length;
			totals.flagsExtra += extra.length;
		}
		report.worlds.push({ id: world.id, locale: world.locale, totals });
		add(report.locales[world.locale], totals);
	}
	return report;
}

const share = (part: number, whole: number) =>
	whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(0)}% (${part}/${whole})`;

/** The report as a table: one line per world, then one per language. */
export function formatReadingReport(report: ReadingReport): string {
	const rows = [
		[
			'world',
			'cases',
			'reading precision',
			'reading recall',
			'flag recall',
			'flags extra',
			'failed'
		],
		...[
			...report.worlds.map((w) => [w.id, w.totals] as const),
			...Object.entries(report.locales).map(
				([locale, totals]) => [`all ${locale}`, totals] as const
			)
		].map(([label, t]) => [
			label,
			`${t.passed}/${t.cases}`,
			share(t.correct, t.read),
			share(t.correct, t.expected),
			share(t.flagsFound, t.flagsExpected),
			String(t.flagsExtra),
			String(t.failed)
		])
	];
	const widths = rows[0]!.map((_, at) => Math.max(...rows.map((row) => row[at]!.length)));
	return rows.map((row) => row.map((cell, at) => cell.padEnd(widths[at]!)).join('  ')).join('\n');
}
