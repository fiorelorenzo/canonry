/**
 * Guardrail 3 for the propose tools: a proposal shows its evidence, which entry and which sentence,
 * and never a bare confidence score. So a propose tool takes no proposal without it, and takes it in
 * a shape a model cannot satisfy with a gesture: a quote that has to be there.
 *
 * - `entry`: a sentence of an entry of this world. The entry must exist and be readable by the
 *   caller (a probe cannot learn a GM-only entry exists: it answers exactly like a missing one), and
 *   the quote must be in the text the caller can read, as `get_entry` returns it. Matching is exact
 *   but for what no reader sees: runs of whitespace match any run, and `[[mention]]` brackets match
 *   with or without.
 * - `source`: a passage of something the caller was given (a session transcript, an imported page, a
 *   document the GM pasted into their assistant). Canonry holds a copy only for a caller whose
 *   context carries its sources (`ToolContext.sources`: the import loop, the session pipeline), and
 *   then the quote must be in one of them. For a caller it holds nothing of the quote cannot be
 *   checked, so it is stored as quoted and marked `verified: false`, and the card says it was not
 *   checked against anything in the world.
 *
 * What is stored is the quote as it is in the text, not as the model typed it, so a reviewer reads a
 * sentence that exists.
 */
import { stripMentionSyntax, locateSpan } from '@canonry/lang';
import { z } from 'zod';
import { audienceOf, type ToolContext } from './context.js';
import { findEntry, mayRead } from './queries/entries.js';
import { entryReference } from './schemas.js';
import { ToolError } from './tool.js';

/** Long enough to be a sentence and not a word, short enough to be one sentence and not a page. */
export const EVIDENCE_QUOTE_MIN = 10;
export const EVIDENCE_QUOTE_MAX = 600;
export const EVIDENCE_MAX_ITEMS = 5;
/** What a `source` item names to mean the person's own message (`ToolContext.request`). */
export const REQUEST_SOURCE = 'request';

const Quote = z
	.string()
	.trim()
	.min(EVIDENCE_QUOTE_MIN)
	.max(EVIDENCE_QUOTE_MAX)
	.describe(
		'The sentence, copied exactly as it is written, in the language it is written in. Not a ' +
			'paraphrase and not a summary: a quote that is not in the text is refused.'
	);

export const EvidenceInputSchema = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('entry'),
		entry: entryReference.describe('The entry the sentence is in, by slug or id.'),
		quote: Quote
	}),
	z.object({
		type: z.literal('source'),
		source: z
			.string()
			.trim()
			.min(1)
			.max(300)
			.describe(
				'Where the passage comes from, as the person would recognise it: a document title, ' +
					'a session transcript, a link.'
			),
		quote: Quote
	})
]);
export type EvidenceInput = z.infer<typeof EvidenceInputSchema>;

/** The `evidence` field every propose tool takes. At least one item, and a list: a claim read off
 * two sentences cites both. */
export const evidenceInput = z
	.array(EvidenceInputSchema)
	.min(1)
	.max(EVIDENCE_MAX_ITEMS)
	.describe(
		'Why this should be in the world: at least one quote, each a sentence of an entry (type ' +
			'"entry") or a passage of a source you were given (type "source"). A proposal without evidence ' +
			'is refused. The GM reads the quotes beside what you propose.'
	);

/** What a proposal stores as its evidence (`proposal.evidence`), read back by the proposal card
 * (`apps/web/.../proposals/evidence.ts`) and by `pending_proposals`. */
export type StoredEvidence =
	| { kind: 'instruction'; instruction: string }
	| { kind: 'entry_quote'; entityId: string; entityName: string; quote: string }
	| { kind: 'source_quote'; source: string; quote: string; verified: boolean };

/** Whether `quote` is in `text`, and the text as `text` has it there. */
function quotedIn(text: string, quote: string): string | null {
	const plain = stripMentionSyntax(text);
	const wanted = stripMentionSyntax(quote);
	const span = locateSpan(plain, wanted);
	return span ? plain.slice(span.start, span.end) : null;
}

/** Whether a quote is long enough to be a sentence once what no reader sees is taken off it:
 * `[[ab]][[cd]]` is twelve characters and four letters. */
function longEnough(quote: string): boolean {
	return stripMentionSyntax(quote).trim().length >= EVIDENCE_QUOTE_MIN;
}

function refuse(index: number, message: string): ToolError {
	return new ToolError('invalid_input', `Evidence ${index + 1}: ${message}`, {
		reason: 'evidence'
	});
}

/** Resolves every evidence item against the world, or throws on the first that fails. The one
 * place the rule lives, so the three propose tools cannot differ in what they accept. */
export async function resolveEvidence(
	ctx: ToolContext,
	items: readonly EvidenceInput[]
): Promise<StoredEvidence[]> {
	const stored: StoredEvidence[] = [];
	for (const [index, item] of items.entries()) {
		// The message is stored whole by `fileProposal`, so what was quoted of it is not checked.
		if (ctx.request && item.type === 'source' && item.source === REQUEST_SOURCE) continue;
		if (!longEnough(item.quote)) {
			throw refuse(
				index,
				`the quote is too short to be a sentence (at least ${EVIDENCE_QUOTE_MIN} characters, not counting [[mention]] brackets). Quote the whole sentence.`
			);
		}
		if (item.type === 'source') {
			const sources = ctx.sources;
			if (sources === undefined) {
				stored.push({
					kind: 'source_quote',
					source: item.source,
					quote: item.quote,
					verified: false
				});
				continue;
			}
			const named = sources.filter(
				(source) => source.id === item.source || source.title === item.source
			);
			if (named.length === 0) {
				throw refuse(
					index,
					`there is no source "${item.source}" to quote here. ` +
						(sources.length > 0
							? `The sources are: ${sources.map((source) => `"${source.title}"`).join(', ')}.`
							: 'No source was given for this call, so cite an entry of the world instead.')
				);
			}
			const found = named
				.map((source) => quotedIn(source.text, item.quote))
				.find((q) => q !== null);
			if (found === undefined || found === null) {
				throw refuse(
					index,
					`the quote is not in "${item.source}". Quote a passage exactly as it is written there.`
				);
			}
			stored.push({ kind: 'source_quote', source: item.source, quote: found, verified: true });
			continue;
		}

		const entry = await findEntry(ctx, item.entry);
		// The same words for an entry that does not exist and one a table caller may not see.
		if (!entry) throw refuse(index, `no entry "${item.entry}" in this world.`);
		if (!mayRead(ctx, entry)) {
			throw refuse(
				index,
				`"${entry.name}" has not been revealed to the table, so its text cannot be cited. ` +
					'Cite an entry whose text you can read.'
			);
		}
		const found = quotedIn(entry.body, item.quote);
		if (found === null) {
			throw refuse(
				index,
				`the quote is not in "${entry.name}". Copy a sentence exactly as get_entry returns it` +
					(audienceOf(ctx.caller) === 'gm' ? '.' : ' for you.')
			);
		}
		stored.push({ kind: 'entry_quote', entityId: entry.id, entityName: entry.name, quote: found });
	}
	return stored;
}
