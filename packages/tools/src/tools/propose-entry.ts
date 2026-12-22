import { sql, uniqueEntitySlug } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { z } from 'zod';
import { evidenceInput, resolveEvidence } from '../evidence.js';
import { findEntryNamed } from '../queries/entries.js';
import {
	ProposalFiledSchema,
	alreadyFiled,
	fileProposal,
	pendingDraftSlugs,
	pendingEntryNamed
} from '../queries/file-proposal.js';
import { requireKnownKind } from '../queries/vocabulary.js';
import type { ToolContext } from '../context.js';
import { defineTool, ToolError } from '../tool.js';

const MAX_BODY = 50_000;

/** `slug` or the first `slug-2`, `slug-3`... that no entry and no pending draft has: a draft is not
 * an entry yet, so `uniqueEntitySlug` cannot see the slug it holds. */
async function freeSlug(ctx: ToolContext, slug: string): Promise<string> {
	const [entries, drafts] = await Promise.all([
		ctx.db
			.select({ slug: entity.slug })
			.from(entity)
			.where(
				sql`${entity.universeId} = ${ctx.universe.id} and (${entity.slug} = ${slug} or ${entity.slug} like ${`${slug}-%`})`
			),
		pendingDraftSlugs(ctx, slug)
	]);
	const taken = new Set([...entries.map((row) => row.slug), ...drafts]);
	let free = slug;
	for (let n = 2; taken.has(free); n += 1) free = `${slug}-${n}`;
	return free;
}

export const proposeEntry = defineTool({
	name: 'propose_entry',
	title: 'Propose a new entry',
	description:
		'Propose a new entry for the world: a name, a kind and its whole text. It only files a ' +
		'proposal for the GM to read and accept or reject in Canonry: nothing is created and you cannot ' +
		'accept it. Evidence is required: at least one quote, each a sentence of an existing entry or a ' +
		'passage of a source you were given, copied exactly. A call with no evidence, or a quote that is ' +
		'not in the text, is refused. Check first, with list_entries or search_canon, that the entry does ' +
		'not exist: a name that an existing entry already has is refused, and you should use propose_edit ' +
		'for that entry. Write only what the evidence and the GM say: do not invent details. Write the ' +
		'text in markdown in the language of the world, and link other entries as [[Name]]. It returns ' +
		'the proposal id, never a claim that anything changed or that the world is consistent.',
	inputSchema: z.object({
		name: z.string().trim().min(1).max(200).describe('The entry’s name.'),
		kind: z
			.string()
			.trim()
			.min(1)
			.max(100)
			.describe(
				'The kind’s key (character, place, faction, item, event, session, or a kind of this world).'
			),
		aliases: z
			.array(z.string().trim().min(1).max(200))
			.max(20)
			.default([])
			.describe('Other names the entry goes by, in any language.'),
		body: z
			.string()
			.trim()
			.min(1)
			.max(MAX_BODY)
			.describe('The entry’s text in markdown, with other entries as [[Name]].'),
		summary: z
			.string()
			.trim()
			.min(1)
			.max(500)
			.describe('One or two sentences for the GM: what you are proposing and why.'),
		evidence: evidenceInput
	}),
	outputSchema: ProposalFiledSchema.extend({
		entry: z.object({ name: z.string(), kind: z.string() })
	}),
	annotations: {
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false
	},
	scope: 'canon:propose',
	async run(ctx, input) {
		await requireKnownKind(ctx, input.kind);
		const clash = await findEntryNamed(ctx, input.name);
		if (clash) {
			throw new ToolError(
				'invalid_input',
				`An entry already goes by "${input.name}": "${clash.name}" (${clash.slug}). ` +
					'Use propose_edit to change it instead of proposing a second one.',
				{ reason: 'name_taken', name: input.name }
			);
		}
		const aliasClash = await Promise.all(input.aliases.map((alias) => findEntryNamed(ctx, alias)));
		const taken = aliasClash.find((entry) => entry !== undefined);
		if (taken) {
			throw new ToolError(
				'invalid_input',
				`An entry already goes by "${taken.name}" (${taken.slug}), which is one of the aliases. ` +
					'Use propose_edit to change it, or drop the alias.',
				{ reason: 'name_taken', name: taken.name }
			);
		}
		const evidence = await resolveEvidence(ctx, input.evidence);
		const waiting = await pendingEntryNamed(ctx, input.name);
		if (waiting) {
			const same =
				waiting.patch.type === input.kind &&
				waiting.patch.body === input.body &&
				JSON.stringify(waiting.patch.aliases ?? []) === JSON.stringify(input.aliases);
			// A retry lands on what is already waiting; a different entry under the same name
			// waits for the GM's answer to the first.
			if (!same) {
				throw new ToolError(
					'invalid_input',
					`A proposal for an entry named "${input.name}" from you is already waiting for the GM. Wait for it to be accepted or rejected before proposing another.`,
					{ reason: 'draft_waiting', name: input.name }
				);
			}
			return {
				...alreadyFiled(ctx, waiting.id, 'draft_entity'),
				entry: { name: input.name, kind: input.kind }
			};
		}
		// Taken across every entry of the world, hidden ones included, so the slug is unique when it
		// is accepted; it is never returned, because a suffix would tell a caller something exists.
		const slug = await freeSlug(ctx, await uniqueEntitySlug(ctx.db, ctx.universe.id, input.name));
		const filed = await fileProposal(ctx, {
			kind: 'draft_entity',
			targetEntityId: null,
			rationale: input.summary,
			evidence,
			draft: `${input.name}\n${input.body}`,
			patch: {
				type: input.kind,
				name: input.name,
				slug,
				aliases: input.aliases,
				body: input.body
			}
		});
		return { ...filed, entry: { name: input.name, kind: input.kind } };
	}
});
