import { describe, expect, it } from 'vitest';
import { canonDetector } from '../src/constraints/detector.js';
import { runConstraintEval } from '../src/constraints/runner.js';
import { AUDIT_GOLD_CLAIM_FORMS, constraintWorlds } from '../src/constraints/corpus/index.js';
import type { ConstraintDetector } from '../src/constraints/types.js';

const none: ConstraintDetector = () => [];
/** Raises a flag on every case, the right ones or not: the noisy detector. */
const everything: ConstraintDetector = ({ world, claims }) =>
	world.cases
		.flatMap((c) => c.expect)
		.concat(
			claims.length > 0
				? [{ rule: 'functional_overlap' as const, about: 'Nobody', claims: ['not a claim'] }]
				: []
		);

describe('the constraint eval corpus', () => {
	it('has the planted contradiction that comes down to claims, the synthetic cases for the other rules and what must be left alone', () => {
		const kinds = constraintWorlds.flatMap((w) => w.cases.map((c) => c.kind));
		expect(kinds.filter((k) => k === 'planted')).toHaveLength(1);
		expect(kinds.filter((k) => k === 'synthetic')).toHaveLength(4);
		expect(kinds.filter((k) => k === 'must_not_flag').length).toBeGreaterThanOrEqual(4);
		const rules = new Set(
			constraintWorlds.flatMap((w) => w.cases.flatMap((c) => c.expect.map((e) => e.rule)))
		);
		expect([...rules].sort()).toEqual([
			'acts_after_end',
			'domain_range',
			'functional_overlap',
			'two_holders',
			'two_places'
		]);
	});

	it('says what the rules can see of each of the ten planted contradictions of the labelled audit pairs, and names a case for the one they do', () => {
		expect(AUDIT_GOLD_CLAIM_FORMS.map((p) => p.id).sort()).toEqual(
			Array.from({ length: 10 }, (_, i) => `audit-${String(i + 1).padStart(2, '0')}`)
		);
		const count = (verdict: string) =>
			AUDIT_GOLD_CLAIM_FORMS.filter((p) => p.verdict === verdict).length;
		expect([count('seen'), count('claim_not_seen'), count('none')]).toEqual([1, 2, 7]);
		const planted = constraintWorlds.flatMap((w) => w.cases).filter((c) => c.kind === 'planted');
		expect(planted.map((c) => c.origin)).toEqual(
			AUDIT_GOLD_CLAIM_FORMS.filter((p) => p.verdict === 'seen').map((p) => p.id)
		);
	});
});

describe('runConstraintEval', () => {
	it('the rule library raises every expected flag and nothing else', async () => {
		const report = await runConstraintEval(constraintWorlds, canonDetector, AUDIT_GOLD_CLAIM_FORMS);
		for (const score of report.cases) {
			expect(score, score.caseId).toMatchObject({ missed: [], extra: [] });
		}
		expect(report).toMatchObject({
			plantedFound: 1,
			plantedTotal: 1,
			syntheticFound: 4,
			syntheticTotal: 4,
			casesWithExtraFlags: 0
		});
	});

	it('a detector that finds nothing misses every flag a case expects', async () => {
		const report = await runConstraintEval(constraintWorlds, none);
		expect(report.plantedFound).toBe(0);
		expect(report.syntheticFound).toBe(0);
		expect(report.cases.flatMap((c) => c.missed)).toHaveLength(
			constraintWorlds.flatMap((w) => w.cases).flatMap((c) => c.expect).length
		);
	});

	it('counts a flag nothing expected against the case, even when it found the planted one', async () => {
		const report = await runConstraintEval(constraintWorlds, everything);
		expect(report.casesWithExtraFlags).toBe(report.cases.length);
		expect(report.plantedFound).toBe(0);
	});
});
