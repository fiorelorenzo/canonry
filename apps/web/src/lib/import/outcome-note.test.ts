/**
 * issue #263: `import_job.outcome_note` is a `{ v: 1, kind, ... }` payload now
 * (`job-runner.ts`'s `buildOutcomeNote`), rendered in the reader's locale here rather
 * than stored as an already-English sentence. Two things to prove: the Italian catalogue
 * actually renders Italian for each payload shape, and a note written before this issue
 * (plain English, not JSON) still renders as sensible text instead of throwing or coming
 * back empty.
 */
import { describe, expect, it as vitestIt } from 'vitest';
import { renderOutcomeNote } from './outcome-note.js';

describe('renderOutcomeNote (issue #263)', () => {
	vitestIt('gives no page count where what waits was all paid for (LOR-2087)', () => {
		const raw = JSON.stringify({ v: 1, kind: 'waiting', documents: 1, pages: 0 });
		expect(renderOutcomeNote('en', raw)).toContain('1 page still to read.');
		expect(renderOutcomeNote('it', raw)).toContain('Da leggere: 1 pagina.');
	});
	vitestIt('a finished job with no issues reads as a plain Italian sentence', () => {
		const raw = JSON.stringify({ v: 1, kind: 'finished', documents: 3, proposals: 5 });
		const rendered = renderOutcomeNote('it', raw);
		expect(rendered).toBe('3 pagine lette, 5 proposte');
	});

	vitestIt(
		'the ceiling-stop banner from the issue itself renders as Italian, not the stored English detail',
		() => {
			const raw = JSON.stringify({
				v: 1,
				kind: 'offender',
				offender: {
					path: 'valdris Campaign/Settlements/Millbrook.htm',
					reason: 'step_worst_case_exceeds_budget',
					othersCount: 2
				}
			});
			const rendered = renderOutcomeNote('it', raw);
			expect(rendered).toBe(
				'valdris Campaign/Settlements/Millbrook.htm: il passo successivo potrebbe costare più dei crediti ' +
					'rimasti per l’importazione (e altre 2 pagine non finite)'
			);
			expect(rendered).not.toContain('worst case');
			expect(rendered).not.toContain('remaining credit budget');
		}
	);

	vitestIt('a lossy suffix attaches after the base sentence, in locale', () => {
		const raw = JSON.stringify({
			v: 1,
			kind: 'finished',
			documents: 1,
			proposals: 1,
			lossy: { path: 'notes/g.md', count: 1, othersCount: 0 }
		});
		const rendered = renderOutcomeNote('it', raw);
		expect(rendered).toContain('1 pagina letta, 1 proposta;');
		expect(rendered).toContain('notes/g.md ha perso 1 modifica');
	});

	vitestIt(
		'an unrecognised offender reason still renders via the "other" fallback, not a crash',
		() => {
			const raw = JSON.stringify({
				v: 1,
				kind: 'offender',
				offender: {
					path: 'notes/x.md',
					reason: 'other',
					othersCount: 0,
					text: 'something the classifier does not recognise yet'
				}
			});
			expect(() => renderOutcomeNote('it', raw)).not.toThrow();
			expect(renderOutcomeNote('it', raw)).toContain(
				'something the classifier does not recognise yet'
			);
		}
	);

	vitestIt(
		'a note written before this change (plain English, not JSON) still renders as sensible text, not a crash or an empty banner',
		() => {
			const legacy =
				"notes/a.md: this step's worst case would not fit this job's remaining credit budget " +
				'(and 2 other document(s) that did not finish cleanly)';
			expect(() => renderOutcomeNote('it', legacy)).not.toThrow();
			expect(renderOutcomeNote('it', legacy)).toBe(legacy);
			expect(renderOutcomeNote('en', legacy)).toBe(legacy);
		}
	);

	vitestIt('the empty-string column default renders as no note at all, in either locale', () => {
		expect(renderOutcomeNote('it', '')).toBeNull();
		expect(renderOutcomeNote('en', '')).toBeNull();
	});

	vitestIt('a finished page keeps only the warnings, without the counts it shows itself', () => {
		const raw = JSON.stringify({
			v: 1,
			kind: 'finished',
			documents: 2,
			proposals: 3,
			uncarried: { path: 'notes/a.md', count: 1 },
			lossy: { path: 'notes/g.md', count: 1, othersCount: 0 }
		});
		const warnings = renderOutcomeNote('en', raw, { warningsOnly: true });
		expect(warnings).toBe('notes/g.md lost 1 change, probably because an answer was cut off');
	});
});
