/** A run or a comparison as Markdown. Ids and numbers only, so a private world prints nothing
 * of itself. */
import { groupKey, round, type Comparison } from './compare.js';
import type { RunRecord } from './record.js';
import { COMMON_METRICS } from './suite.js';

const table = (head: string[], rows: string[][]) =>
	[head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

export function comparisonReport(
	comparison: Comparison,
	names: { reference: string; candidate: string }
): string {
	const lines = [`# ${names.candidate} against ${names.reference}`];
	if (comparison.models.length > 0) lines.push(`Models changed: ${comparison.models.join(', ')}`);
	if (comparison.critics) lines.push(`Critics changed: ${comparison.critics}`);
	lines.push(
		table(
			['suite', 'world', 'metric', 'reference', 'candidate', 'counts past', 'verdict'],
			comparison.rows.map((r) => [
				r.suite,
				r.world,
				r.metric,
				round(r.reference),
				round(r.candidate),
				r.limit === null ? '' : round(r.limit),
				r.verdict
			])
		)
	);
	if (comparison.flipped.length > 0) {
		lines.push(
			'## Flipped cases',
			comparison.flipped
				.map(
					(f) =>
						`- ${f.better ? 'better' : 'worse'}: ${f.case} ${f.metric} ` +
						`${round(f.reference)} -> ${round(f.candidate)}`
				)
				.join('\n')
		);
	}
	if (comparison.added.length > 0) {
		lines.push(`Not in the reference: ${comparison.added.join(', ')}`);
	}
	if (comparison.notRun.length > 0) {
		lines.push(
			`## ${comparison.notRun.length} case(s) not compared: the candidate is partial`,
			comparison.notRun.map((c) => `- ${c}`).join('\n')
		);
	}
	if (comparison.known.length > 0) {
		lines.push('## Known to fail', comparison.known.map((k) => `- ${k}`).join('\n'));
	}
	lines.push(
		comparison.regressions.length === 0
			? 'No regression.'
			: `## ${comparison.regressions.length} regression(s)\n\n` +
					comparison.regressions.map((r) => `- ${r}`).join('\n')
	);
	return lines.join('\n\n');
}

export function runReport(run: RunRecord): string {
	const lines = [
		`# ${run.id}`,
		`${run.tier}, commit ${run.commit.slice(0, 8)}${run.dirty ? ' (dirty tree)' : ''}, ` +
			`${run.cases.length} cases, billed ${run.spentUsd.toFixed(4)} USD of ${run.budgetUsd} USD` +
			(run.partial ? '. **Partial: the run stopped before every case ran.**' : '.'),
		Object.entries(run.models)
			.map(([purpose, model]) => `${purpose}: ${model}`)
			.join(', ')
	];

	const checked = run.cases.flatMap((c) =>
		c.metrics.checkedShare === undefined ? [] : [Number(c.metrics.checkedShare)]
	);
	if (checked.some((share) => share < 1)) {
		lines.push(
			'**Draft labels**: not every label these scores are read against has been checked by a person ' +
				'(`checkedShare`).'
		);
	}

	const groups = Map.groupBy(run.cases, groupKey);
	const rows: string[][] = [];
	for (const [key, cases] of groups) {
		const names = [...new Set(cases.flatMap((c) => Object.keys(c.metrics)))];
		for (const metric of names) {
			const values = cases.flatMap((c) => (metric in c.metrics ? [c.metrics[metric]!] : []));
			const falses = values.filter((v) => v === false).length;
			const numbers = values.map(Number);
			const total = numbers.reduce((a, v) => a + v, 0);
			const additive = metric in COMMON_METRICS && metric !== 'latencyMs';
			rows.push([
				key,
				metric,
				additive ? `${round(total)} total` : `${round(total / numbers.length)} mean`,
				String(numbers.length),
				typeof values[0] === 'boolean' ? String(falses) : ''
			]);
		}
	}
	lines.push(table(['suite/world', 'metric', 'value', 'cases', 'false'], rows));

	const cut = run.cases.filter((c) => c.cut);
	if (cut.length > 0) {
		lines.push(
			'## Cut at the budget, not scored',
			cut.map((c) => `- ${c.suite}/${c.world}/${c.id}`).join('\n')
		);
	}

	const failed = run.cases.filter((c) => c.error !== null);
	if (failed.length > 0) {
		lines.push(
			'## Failed cases',
			failed.map((c) => `- ${c.suite}/${c.world}/${c.id}: ${c.error}`).join('\n')
		);
	}
	if (run.findings.length > 0) {
		lines.push(
			'## Findings',
			run.findings
				.map(
					(f) =>
						`- ${f.kind} ${f.suite} ${f.caseId ?? '(preparation)'} ${f.model}` +
						(f.kind === 'unrecorded'
							? `: the gateway served ${f.gatewayTokens} tokens, model_call has ${f.recordedTokens}`
							: '')
				)
				.join('\n')
		);
	}
	return lines.join('\n\n');
}
