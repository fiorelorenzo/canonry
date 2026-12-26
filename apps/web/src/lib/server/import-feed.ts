/**
 * What an import's progress page shows of each proposal (LOR-1598): its name, its kind, what
 * became of it, and the passage of the source it was read from (guardrail 3). The passage is
 * cut from the uploaded file at the span the proposal carries, and kept: it never changes, and
 * the page asks every second while the job runs.
 */
import { plainPreview } from '#lib/components/entries/plain-preview.ts';
import type { ProposalSummary } from '#lib/components/onboarding/proposalView.ts';
import { UploadReaderError } from '@canonry/import';
import { takeStoredRead } from '#lib/server/large-work.ts';
import { openArtefact, type ImportJobRow, type ProposalRow } from '#lib/server/onboarding.ts';

const QUOTE_LENGTH = 220;
const KEPT = 5000;
const quotes = new Map<string, { quote: string | null; path: string | null }>();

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

/** The span of a source, never stopping inside a word, and marked when the source goes on. */
function passage(source: string, start: number, end: number): string {
	const rest = /^\S*/.exec(source.slice(end))![0];
	const whole = /\S$/.test(source.slice(start, end)) ? end + rest.length : end;
	const text = source.slice(start, whole).trimEnd();
	return source.slice(whole).trim() ? `${text} …` : text;
}

export async function importFeed(
	job: ImportJobRow,
	proposals: ProposalRow[]
): Promise<ProposalSummary[]> {
	let unread = proposals.filter((row) => !quotes.has(row.id));
	// Reading the upload takes a place like any read of it; without one the passages wait for
	// the next time the page asks.
	const release = unread.length
		? await takeStoredRead(job.createdBy ?? job.id, job.artefactPath)
		: null;
	if (!release) unread = [];
	if (unread.length > 0) {
		if (quotes.size > KEPT) quotes.clear();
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
		for (const row of unread) {
			const span = spanOf(row.evidence);
			let text: string | null = null;
			if (span && reader) {
				if (!texts.has(span.path)) {
					const read = await reader.read(span.path).catch(() => null);
					texts.set(span.path, read?.content ?? null);
				}
				const source = texts.get(span.path);
				text = source ? passage(source, span.start, span.end) : null;
			}
			if (reader?.takeFailure()) break;
			// A passage that is a data file's own syntax says nothing to a reader.
			const readable = text && !/^\s*[{[<]/.test(text) ? plainPreview(text, QUOTE_LENGTH) : '';
			quotes.set(row.id, { quote: readable || null, path: span?.path ?? null });
		}
		reader?.close();
	}
	release?.();
	return proposals.map((row) => ({
		id: row.id,
		kind: row.kind,
		patch: row.patch,
		rationale: row.rationale,
		outcome: row.outcome,
		...(quotes.get(row.id) ?? { quote: null, path: null })
	}));
}
