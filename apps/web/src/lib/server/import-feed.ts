/**
 * What an import's progress page shows of each proposal (LOR-1598): its name, its kind, what
 * became of it, and the passage of the source it was read from (guardrail 3). The passage is
 * cut from the uploaded file at the span the proposal carries, and kept: it never changes, and
 * the page asks every second while the job runs.
 */
import { plainPreview } from '#lib/components/entries/plain-preview.ts';
import type { ProposalSummary } from '#lib/components/onboarding/proposalView.ts';
import { importRationaleOf } from '@canonry/copilot';
import { UploadReaderError } from '@canonry/import';
import type { Locale } from '#lib/i18n/index.ts';
import { takeStoredRead } from '#lib/server/large-work.ts';
import { openArtefact, type ImportJobRow, type ProposalRow } from '#lib/server/onboarding.ts';

const QUOTE_LENGTH = 220;
const KEPT = 5000;
type Passage = { quote: string | null; path: string | null; page: number | null };
const quotes = new Map<string, Passage>();

function spanOf(evidence: unknown): { path: string; start: number; end: number } | null {
	const shape = evidence as {
		sourceRef?: { path?: unknown };
		evidenceSpan?: { start?: unknown; end?: unknown };
	} | null;
	const path = shape?.sourceRef?.path;
	const start = shape?.evidenceSpan?.start;
	const end = shape?.evidenceSpan?.end;
	return typeof path === 'string' && typeof start === 'number' && typeof end === 'number'
		? { path, start, end }
		: null;
}

/** A bullet a list arrives with out of a PDF or an HTML export: one that stands alone, since a
 * run of dots is a rating. */
const MARK = '(?<!\\S)[•◦▪▫‣●○∙](?!\\S)';
const NEXT_MARK = new RegExp(`^${MARK.slice('(?<!\\S)'.length)}`);
const EDGE_MARKS = new RegExp(`^(?:\\s*${MARK})+|(?:\\s*${MARK})+\\s*$`, 'g');
const INNER_MARKS = new RegExp(`([.;:,!?])?\\s*${MARK}\\s*`, 'g');

/** Where the quote of a span opens: at the start of the word it begins in. A span that begins
 * inside the last word of a list item means the item after it. */
function opening(source: string, start: number, end: number): number {
	const head = /\S*$/.exec(source.slice(0, start))![0];
	if (!head || !/^\S/.test(source.slice(start, start + 1))) return start;
	const next = start + /^\S*\s*/.exec(source.slice(start, end))![0].length;
	return NEXT_MARK.test(source.slice(next, next + 2)) ? next : start - head.length;
}

/** The span of a source in whole words and without its list marks, marked when the source goes
 * on. */
function passage(source: string, start: number, end: number): string {
	const rest = /^\S*/.exec(source.slice(end))![0];
	const whole = /\S$/.test(source.slice(start, end)) ? end + rest.length : end;
	const text = source
		.slice(opening(source, start, end), whole)
		.replace(EDGE_MARKS, '')
		.trim()
		.replace(INNER_MARKS, (_, stop?: string) => (stop ? `${stop} ` : '; '));
	return source.slice(whole).trim() ? `${text} …` : text;
}

export async function importFeed(
	job: ImportJobRow,
	proposals: ProposalRow[],
	locale: Locale
): Promise<ProposalSummary[]> {
	if (quotes.size > KEPT) quotes.clear();
	// A PDF's card carries its words and page; only the others are cut from the file.
	for (const row of proposals) {
		if (quotes.has(row.id)) continue;
		const kept = row.evidence as {
			sourceRef?: { path?: unknown };
			quote?: unknown;
			page?: unknown;
		} | null;
		if (typeof kept?.quote === 'string' && typeof kept.page === 'number') {
			quotes.set(row.id, {
				quote: plainPreview(kept.quote, QUOTE_LENGTH) || null,
				path: typeof kept.sourceRef?.path === 'string' ? kept.sourceRef.path : null,
				page: kept.page
			});
		}
	}
	let unread = proposals.filter((row) => !quotes.has(row.id));
	// Reading the upload takes a place like any read of it; without one the passages wait for
	// the next time the page asks.
	const release = unread.length
		? await takeStoredRead(job.createdBy ?? job.id, job.artefactPath)
		: null;
	if (!release) unread = [];
	if (unread.length > 0) {
		// An upload that is gone, or a file that is not in it any more, leaves the path alone.
		// Only a reader that is free now: the page asks again shortly, and uploads come first.
		const reader = await openArtefact(job.artefactPath, {
			owner: job.createdBy ?? job.id,
			waitMs: 0
		}).catch((error: unknown) => {
			// Nothing is kept of a reading that could not be made: the next asking tries again.
			if (error instanceof UploadReaderError) unread = [];
			return null;
		});
		const texts = new Map<string, string | null>();
		let failed = false;
		for (const row of unread) {
			const span = spanOf(row.evidence);
			let text: string | null = null;
			if (span && reader) {
				if (!texts.has(span.path)) {
					const read = await reader.read(span.path).catch((error: unknown) => {
						// The reading's process, not the file: nothing is kept of what follows.
						failed ||= error instanceof UploadReaderError;
						return null;
					});
					texts.set(span.path, read?.content ?? null);
				}
				const source = texts.get(span.path);
				text = source ? passage(source, span.start, span.end) : null;
			}
			if (failed) break;
			// A passage that is a data file's own syntax says nothing to a reader.
			const readable = text && !/^\s*[{[<]/.test(text) ? plainPreview(text, QUOTE_LENGTH) : '';
			quotes.set(row.id, { quote: readable || null, path: span?.path ?? null, page: null });
		}
		reader?.close();
	}
	release?.();
	return proposals.map((row) => ({
		id: row.id,
		kind: row.kind,
		patch: row.patch,
		rationale: importRationaleOf(row.evidence, locale) ?? row.rationale,
		outcome: row.outcome,
		...(quotes.get(row.id) ?? { quote: null, path: null, page: null })
	}));
}
