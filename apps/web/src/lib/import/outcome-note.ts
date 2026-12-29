/**
 * issue #263: `import_job.outcome_note` (`job-runner.ts`'s `buildOutcomeNote`) is a
 * stable `{ v: 1, kind, ... }` JSON payload now, not an English sentence - it is
 * settled once, then read back later by whichever reader opens the job, possibly in a
 * different locale than the one that ran it. This is the one place that turns the
 * payload back into a sentence, in the *reader's* locale, at display time - both the
 * onboarding job status page and the review surface's status banner call this rather
 * than rendering `job.outcomeNote` directly.
 *
 * A note written before this issue shipped is not valid `v: 1` JSON - `parseOutcomeNote`
 * comes back with `{ kind: 'legacy', text }`, and this renders that text verbatim rather
 * than crashing or going blank. The empty-string column default parses to `null`, which
 * this also returns as `null` so callers keep their existing `{#if outcomeNote}` guard.
 */
import { parseOutcomeNote, type OutcomeNoteOffenderReason } from '@canonry/import/outcome-note';
import { messages, type Locale, type Messages } from '#lib/i18n/index.ts';

type OffenderReasonCatalogue = Messages['import']['outcomeNote']['offenderReason'];

function offenderReasonText(
	catalogue: OffenderReasonCatalogue,
	offender: {
		reason: OutcomeNoteOffenderReason;
		errorName?: string;
		toolName?: string;
		loopCount?: number;
		text?: string;
	}
): string {
	switch (offender.reason) {
		case 'model_call_failed':
			return catalogue.model_call_failed(offender.errorName ?? '');
		case 'loop_guard':
			return catalogue.loop_guard(offender.toolName ?? '', offender.loopCount ?? 0);
		case 'other':
			return catalogue.other(offender.text ?? '');
		default:
			return catalogue[offender.reason];
	}
}

/** Whether a run was stopped because the world's generation was switched off under it, which the
 * headings and status words say instead of the credit ceiling. */
export function stoppedBySwitch(raw: string): boolean {
	return parseOutcomeNote(raw)?.kind === 'generation_off';
}

/** Whether a run read a part of its import and left the rest waiting for credits, which the
 * heading says instead of the credit ceiling. */
export function leftWaiting(raw: string): boolean {
	return parseOutcomeNote(raw)?.kind === 'waiting';
}

/** Whether the note itself says how many documents were left unread (LOR-2091), which the
 * page then does not say again. */
export function saysNotRead(raw: string): boolean {
	return parseOutcomeNote(raw)?.kind === 'not_read';
}

export function renderOutcomeNote(locale: Locale, raw: string): string | null {
	const parsed = parseOutcomeNote(raw);
	if (parsed === null) return null;
	if (parsed.kind === 'legacy') return parsed.text || null;

	const t = messages(locale).import.outcomeNote;
	let base: string;
	switch (parsed.kind) {
		case 'finished':
			base = t.finished(parsed.documents, parsed.proposals);
			break;
		case 'no_documents':
			base = t.noDocuments;
			break;
		case 'rules_only':
			base = t.rulesOnly;
			break;
		case 'not_read':
			base = t.notRead(parsed.documents);
			break;
		case 'interrupted':
			base = t.interrupted;
			break;
		case 'no_credits':
			base = t.noCredits;
			break;
		case 'waiting':
			base = t.waiting(parsed.documents, parsed.pages);
			break;
		case 'unchanged':
			base = t.unchanged(parsed.documents);
			break;
		case 'stopped_no_offender':
			base = t.stoppedNoOffender(parsed.documents, parsed.proposals);
			break;
		case 'generation_off':
			base = t.generationOff(parsed.documents, parsed.proposals);
			break;
		case 'offender': {
			const reasonText = offenderReasonText(t.offenderReason, parsed.offender);
			const offenderLine = t.offender(parsed.offender.path, reasonText);
			base =
				parsed.offender.othersCount > 0
					? t.offenderWithOthers(offenderLine, parsed.offender.othersCount)
					: offenderLine;
			break;
		}
	}

	// Both suffixes are appended, and in this order, because they answer different
	// questions: `lossy` is "the run dropped some of its own work", `skippedImages` is
	// "the export held a picture we do not store" (#623). A job can do both.
	const suffixes: string[] = [];
	if (parsed.lossy) {
		const lossyLine = t.lossy(parsed.lossy.path, parsed.lossy.count);
		suffixes.push(
			parsed.lossy.othersCount > 0
				? t.lossyWithOthers(lossyLine, parsed.lossy.othersCount)
				: lossyLine
		);
	}
	if (parsed.skippedImages) {
		suffixes.push(
			t.skippedImages(
				parsed.skippedImages.path,
				parsed.skippedImages.format,
				parsed.skippedImages.count
			)
		);
	}
	if (parsed.embeds) suffixes.push(t.embeds(parsed.embeds.path, parsed.embeds.count));
	if (parsed.tooLong) suffixes.push(t.tooLong(parsed.tooLong.path, parsed.tooLong.count));
	if (parsed.cutPages) suffixes.push(t.cutPages(parsed.cutPages.path, parsed.cutPages.count));
	if (parsed.crowdedPages) {
		suffixes.push(t.crowdedPages(parsed.crowdedPages.path, parsed.crowdedPages.count));
	}
	if (parsed.uncheckedPages) {
		suffixes.push(t.uncheckedPages(parsed.uncheckedPages.path, parsed.uncheckedPages.count));
	}
	if (parsed.uncarried) {
		suffixes.push(t.uncarried(parsed.uncarried.path, parsed.uncarried.count));
	}
	if (parsed.unlisted) {
		suffixes.push(t.unlisted(parsed.unlisted.path, parsed.unlisted.count));
	}
	if (parsed.pagesLeft) {
		const { path, count, others = 0 } = parsed.pagesLeft;
		suffixes.push(t.pagesLeft(path, count, others));
	}
	if (parsed.readSince) {
		suffixes.push(t.readSince(parsed.readSince.path, parsed.readSince.count));
	}
	if (parsed.passedOver) {
		suffixes.push(t.passedOver(parsed.passedOver.path, parsed.passedOver.count));
	}
	if (suffixes.length === 0) return base;
	return [base, ...suffixes].join('; ');
}
