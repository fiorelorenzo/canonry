import { z } from 'zod';
import { audienceOf, type ToolContext } from '../context.js';
import { evidenceInput, resolveEvidence } from '../evidence.js';
import { entryRef, findEntry, mayRead, storedBody } from '../queries/entries.js';
import { ProposalFiledSchema, fileProposal } from '../queries/file-proposal.js';
import { EntryRefSchema, entryReference } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

const Change = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('replace'),
		find: z
			.string()
			.min(1)
			.max(4000)
			.describe(
				'The passage to replace, copied exactly from get_entry (including [[mentions]] and line ' +
					'breaks) and long enough to appear once in the entry.'
			),
		replaceWith: z.string().max(20_000).describe('What it becomes. Empty removes the passage.')
	}),
	z.object({
		type: z.literal('append'),
		text: z
			.string()
			.trim()
			.min(1)
			.max(20_000)
			.describe('Text added after the entry’s last paragraph, in markdown.')
	})
]);
type Change = z.infer<typeof Change>;

/** How many times `needle` occurs in `text`, overlapping ones too. */
function occurrences(text: string, needle: string): number {
	let count = 0;
	for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) count += 1;
	return count;
}

/**
 * The entry's stored body with the changes applied, or the reason one cannot be. Every `find` is
 * located in the body as stored, once, and judged against the text the caller can read: for a
 * non-GM that is the body without its secret blocks, so they can neither target a secret nor learn
 * from "found twice" that one is there, and what they cannot read stays exactly as it was.
 */
function applyChanges(
	ctx: ToolContext,
	entry: { name: string; body: string },
	stored: string,
	changes: readonly Change[]
): string {
	const gm = audienceOf(ctx.caller) === 'gm';
	const edits: { start: number; end: number; text: string }[] = [];
	const appended: string[] = [];
	for (const [index, change] of changes.entries()) {
		if (change.type === 'append') {
			appended.push(change.text);
			continue;
		}
		const readable = occurrences(entry.body, change.find);
		const whole = occurrences(stored, change.find);
		if (gm && readable === 0) {
			throw new ToolError(
				'invalid_input',
				`Change ${index + 1}: the text to replace is not in "${entry.name}". Copy it exactly from get_entry, including [[mentions]] and line breaks.`
			);
		}
		if (gm && readable > 1) {
			throw new ToolError(
				'invalid_input',
				`Change ${index + 1}: the text to replace appears ${readable} times in "${entry.name}". Quote a longer passage so it appears once.`
			);
		}
		if (readable !== 1 || whole !== 1) {
			throw new ToolError(
				'invalid_input',
				`Change ${index + 1}: the text to replace must appear exactly once in what you can read of "${entry.name}". Quote a longer passage, copied exactly from get_entry.`
			);
		}
		const start = stored.indexOf(change.find);
		edits.push({ start, end: start + change.find.length, text: change.replaceWith });
	}
	edits.sort((a, b) => a.start - b.start);
	for (const [i, edit] of edits.entries()) {
		const previous = edits[i - 1];
		if (previous && edit.start < previous.end) {
			throw new ToolError(
				'invalid_input',
				'Two changes replace overlapping text. Merge them into one.'
			);
		}
	}
	let after = stored;
	for (const edit of [...edits].reverse()) {
		after = after.slice(0, edit.start) + edit.text + after.slice(edit.end);
	}
	for (const text of appended) {
		const separator =
			after === '' ? '' : after.endsWith('\n\n') ? '' : after.endsWith('\n') ? '\n' : '\n\n';
		after = `${after}${separator}${text}`;
	}
	return after;
}

export const proposeEdit = defineTool({
	name: 'propose_edit',
	title: 'Propose a change to an entry',
	description:
		'Propose a change to the text of an existing entry, as exact replacements and appended ' +
		'paragraphs. It only files a proposal for the GM to read as a diff and accept or reject in ' +
		'Canonry: the entry is not changed and you cannot accept it. Read the entry with get_entry first: ' +
		'each replacement quotes a passage that appears once in it, exactly. Evidence is required: at ' +
		'least one quote, each a sentence of an existing entry or a passage of a source you were given, ' +
		'copied exactly; a call without it, or with a quote that is not in the text, is refused. Change ' +
		'only what the evidence supports and keep the rest of the entry as it is. An entry the table has ' +
		'not discovered, or a GM-only one, is not available to a caller who is not the GM. It returns the ' +
		'proposal id, never a claim that anything changed or that the world is consistent.',
	inputSchema: z.object({
		entry: entryReference,
		changes: z
			.array(Change)
			.min(1)
			.max(10)
			.describe('Replacements and appended text, in any order.'),
		summary: z
			.string()
			.trim()
			.min(1)
			.max(500)
			.describe('One or two sentences for the GM: what the change is and why.'),
		evidence: evidenceInput
	}),
	outputSchema: ProposalFiledSchema.extend({ entry: EntryRefSchema }),
	annotations: {
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false
	},
	scope: 'canon:propose',
	async run(ctx, input) {
		const found = await findEntry(ctx, input.entry);
		if (!found) throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
		if (!mayRead(ctx, found)) {
			throw new ToolError(
				'forbidden',
				`"${found.name}" has not been revealed to the table, so a change to it cannot be proposed.`
			);
		}
		const stored = await storedBody(ctx, found.id);
		const after = applyChanges(ctx, found, stored, input.changes);
		if (after === stored) {
			throw new ToolError('invalid_input', `The changes leave "${found.name}" exactly as it is.`);
		}
		const evidence = await resolveEvidence(ctx, input.evidence);
		const filed = await fileProposal(ctx, {
			kind: 'update',
			targetEntityId: found.id,
			rationale: input.summary,
			evidence,
			patch: { summary: input.summary, before: stored, after }
		});
		return { ...filed, entry: entryRef(found) };
	}
});
