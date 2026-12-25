import { keepPatch } from '@canonry/db';
import { keepsAll, splitSecretBlocks, stripSecretsForPlayers } from '@canonry/lang';
import { z } from 'zod';
import { audienceOf, type ToolContext } from '../context.js';
import { evidenceInput, resolveEvidence } from '../evidence.js';
import { entryRef, findEntry, mayRead, storedBody } from '../queries/entries.js';
import {
	ProposalFiledSchema,
	alreadyFiled,
	fileProposal,
	pendingEditLike
} from '../queries/file-proposal.js';
import { EntryRefSchema, entryReference } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

const Change = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('replace'),
		find: z
			.string()
			.min(1)
			.max(4000)
			.describe('Copied exactly from get_entry, mentions included, long enough to appear once.'),
		replaceWith: z.string().max(20_000).describe('What it becomes. Empty removes the passage.')
	}),
	z.object({
		type: z.literal('append'),
		text: z.string().trim().min(1).max(20_000).describe('Markdown added after the last paragraph.')
	})
]);
type Change = z.infer<typeof Change>;

/** Where `needle` occurs in `text`, overlapping occurrences too, as offsets into `text`. */
function occurrencesIn(text: string, needle: string, base = 0): number[] {
	const at: number[] = [];
	for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) at.push(base + i);
	return at;
}

/**
 * Where `find` is in the stored body, as offsets into it, among the places the caller may touch.
 * The GM may touch the whole body. Anyone else only the `body` segments of what `splitSecretBlocks`
 * cuts it into: each segment is searched on its own and the offsets are the segment's, so a passage
 * that is in a secret or a GM note, or that only exists across the join where a block was removed,
 * is never a match, and a copy of it inside a block is never counted beside one outside: the number
 * of matches can say nothing about what is hidden.
 */
function whereIn(stored: string, find: string, gm: boolean): number[] {
	if (gm) return occurrencesIn(stored, find);
	return splitSecretBlocks(stored).flatMap((segment) =>
		segment.kind === 'body' ? occurrencesIn(segment.text, find, segment.start) : []
	);
}

/**
 * The entry's stored body with the changes applied, or the reason one cannot be. Every `find` is
 * located in the body as stored, once, among the places the caller may touch (`whereIn`): for a
 * non-GM that is outside the secret blocks, so they can neither target a secret nor learn from the
 * answer that one is there, and what they cannot read stays exactly as it was.
 */
function applyChanges(
	ctx: ToolContext,
	entry: { name: string },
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
		const found = whereIn(stored, change.find, gm);
		if (gm && found.length === 0) {
			throw new ToolError(
				'invalid_input',
				`Change ${index + 1}: the text to replace is not in "${entry.name}". Copy it exactly from get_entry, including [[mentions]] and line breaks.`,
				{ reason: 'passage', name: entry.name }
			);
		}
		if (gm && found.length > 1) {
			throw new ToolError(
				'invalid_input',
				`Change ${index + 1}: the text to replace appears ${found.length} times in "${entry.name}". Quote a longer passage so it appears once.`,
				{ reason: 'passage', name: entry.name }
			);
		}
		const start = found[0];
		if (found.length !== 1 || start === undefined) {
			throw new ToolError(
				'invalid_input',
				`Change ${index + 1}: the text to replace must appear exactly once in what you can read of "${entry.name}". Quote a longer passage, copied exactly from get_entry.`,
				{ reason: 'passage', name: entry.name }
			);
		}
		edits.push({ start, end: start + change.find.length, text: change.replaceWith });
	}
	edits.sort((a, b) => a.start - b.start);
	for (const [i, edit] of edits.entries()) {
		const previous = edits[i - 1];
		if (previous && edit.start < previous.end) {
			throw new ToolError(
				'invalid_input',
				'Two changes replace overlapping text. Merge them into one.',
				{ reason: 'passage', name: entry.name }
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
		// A body that ends inside an unclosed secret block swallows what is appended after it,
		// and a caller who cannot read that block must not write into it.
		if (!gm && !stripSecretsForPlayers(after).includes(text)) {
			throw new ToolError(
				'invalid_input',
				`The text cannot be appended to "${entry.name}" as it stands. Replace a passage you can read instead.`,
				{ reason: 'passage', name: entry.name }
			);
		}
	}
	return after;
}

export const proposeEdit = defineTool({
	name: 'propose_edit',
	title: 'Propose a change to an entry',
	description:
		'Propose a change to an entry’s text, as exact replacements and appended paragraphs. It only ' +
		'files a proposal the GM reads as a diff and accepts or rejects: the entry is not changed. Read ' +
		'it with get_entry first. Evidence is required. Change what was asked and keep the rest. A ' +
		'caller who is not the GM cannot change an undiscovered or GM-only entry.',
	inputSchema: z.object({
		entry: entryReference,
		changes: z.array(Change).min(1).max(10),
		summary: z.string().trim().min(1).max(500).describe('To the GM: what changes and why.'),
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
		if (!found) {
			throw new ToolError('not_found', `No entry "${input.entry}" in this world.`, {
				reason: 'no_entry',
				name: input.entry
			});
		}
		if (!mayRead(ctx, found)) {
			throw new ToolError(
				'forbidden',
				`"${found.name}" has not been revealed to the table, so a change to it cannot be proposed.`,
				{ reason: 'hidden_entry', name: found.name }
			);
		}
		const stored = await storedBody(ctx, found.id);
		const drafted = applyChanges(ctx, found, stored, input.changes);
		if (drafted === stored) {
			throw new ToolError('invalid_input', `The changes leave "${found.name}" exactly as it is.`, {
				reason: 'unchanged'
			});
		}
		if (ctx.request?.addOnly && !keepsAll(stored, drafted)) {
			throw new ToolError(
				'invalid_input',
				`The GM asked only to add to "${found.name}". Keep every sentence it has, word for ` +
					'word, and add yours as new sentences.',
				{ reason: 'only_add' }
			);
		}
		const evidence = await resolveEvidence(ctx, input.evidence);
		// LOR-1979: this writer may have read the secrets (`get_entry` shows the GM's side them),
		// so what it adds about one stays one.
		const patch = (await keepPatch(ctx.db, {
			universeId: ctx.universe.id,
			origin: ctx.origin,
			entryId: found.id,
			patch: { summary: input.summary, before: stored, after: drafted },
			...(ctx.request ? { asked: ctx.request.text, given: ctx.request.given?.() } : {}),
			strictness: audienceOf(ctx.caller) === 'gm' ? 'touched' : 'stated'
		})) as { summary: string; before: string; after: string };
		const { after } = patch;
		const waiting = await pendingEditLike(ctx, found.id, after);
		if (waiting) return { ...alreadyFiled(ctx, waiting, 'update'), entry: entryRef(found) };
		const filed = await fileProposal(ctx, {
			kind: 'update',
			targetEntityId: found.id,
			rationale: input.summary,
			evidence,
			draft: `${found.name}\n${after}`,
			patch
		});
		return { ...filed, entry: entryRef(found) };
	}
});
