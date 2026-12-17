import { labelsMatch } from './labels.js';
import type {
	ConstraintCaseScore,
	ConstraintDetector,
	ConstraintReport,
	ConstraintWorld,
	DetectedFlag,
	ExpectedFlag,
	LabelledPairClaimForm
} from './types.js';

function sameFlag(expected: ExpectedFlag, detected: DetectedFlag): boolean {
	return (
		expected.rule === detected.rule &&
		expected.about === detected.about &&
		labelsMatch(expected.claims, detected.claims)
	);
}

/**
 * Scores a detector against every case of every world. A case passes when the detector raises each
 * flag it expects and nothing else: a flag raised that nothing expected is counted against the
 * case however many planted ones it found, because a copilot that raises noise is one the GM
 * learns to dismiss (SPEC.md §5.2).
 */
export async function runConstraintEval(
	worlds: readonly ConstraintWorld[],
	detector: ConstraintDetector,
	labelled: readonly LabelledPairClaimForm[] = []
): Promise<ConstraintReport> {
	const cases: ConstraintCaseScore[] = [];
	for (const world of worlds) {
		for (const entry of world.cases) {
			const detected = await detector({ world, claims: [...world.claims, ...entry.add] });
			const found = entry.expect.filter((expected) => detected.some((d) => sameFlag(expected, d)));
			const missed = entry.expect.filter((expected) => !found.includes(expected));
			const extra = detected.filter((d) => !entry.expect.some((expected) => sameFlag(expected, d)));
			cases.push({
				worldId: world.id,
				caseId: entry.id,
				kind: entry.kind,
				origin: entry.origin ?? null,
				found,
				missed,
				extra
			});
		}
	}
	const passed = (kind: string) =>
		cases.filter((c) => c.kind === kind && c.missed.length === 0 && c.extra.length === 0).length;
	const total = (kind: string) => cases.filter((c) => c.kind === kind).length;
	return {
		cases,
		plantedFound: passed('planted'),
		plantedTotal: total('planted'),
		syntheticFound: passed('synthetic'),
		syntheticTotal: total('synthetic'),
		casesWithExtraFlags: cases.filter((c) => c.extra.length > 0).length,
		labelled: [...labelled]
	};
}
