import { keepPatch, sql, uniqueEntitySlug } from '@canonry/db';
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
import { audienceOf, type ToolContext } from '../context.js';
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

const INVENTED = {
	en: 'Invented: your world did not say this.',
	it: 'Inventato: il tuo mondo non lo diceva.'
} as const;

export const proposeEntry = defineTool({
	name: 'propose_entry',
	title: 'Propose a new entry',
	description:
		'Propose a new entry: a name, a kind and its whole text. It only files a proposal the GM ' +
		'accepts or rejects in Canonry: nothing is created. Evidence is required. Check that the entry does not exist: a ' +
		'name an entry already has is refused, use propose_edit for it. Develop what the person asked ' +
		'for, on what the world says about the entries involved and contradicting none of it; invent ' +
		'freely when asked to. A proposal id is not a change to the world.',
	inputSchema: z.object({
		name: z
			.string()
			.trim()
			.min(1)
			.max(200)
			.describe('The entry’s own name, never "new" or "unnamed" nor other words of the request.'),
		kind: z
			.string()
			.trim()
			.min(1)
			.max(100)
			.describe(
				'A kind key: character, place, faction, item, event, session or one of the world’s.'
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
			.describe('Markdown in the language of the world, other entries linked as [[Name]].'),
		summary: z.string().trim().min(1).max(500).describe('To the GM: what you propose and why.'),
		invented: z
			.boolean()
			.default(false)
			.describe(
				'True when the text is made up: the world says nothing of the thing, or the person ' +
					'asked to invent it.'
			),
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
		// LOR-1979: this writer may have read the secrets (`get_entry` shows the GM's side them),
		// so what it says about one is written inside one.
		const drafted = (await keepPatch(ctx.db, {
			universeId: ctx.universe.id,
			origin: ctx.origin,
			entryId: null,
			patch: {
				type: input.kind,
				name: input.name,
				aliases: input.aliases,
				body: input.body,
				...(input.invented ? { invented: true } : {})
			},
			...(ctx.request ? { asked: ctx.request.text, given: ctx.request.given?.() } : {}),
			strictness: audienceOf(ctx.caller) === 'gm' ? 'touched' : 'stated'
		})) as { type: string; name: string; aliases: string[]; body: string; visibility?: 'gm_only' };
		const waiting = await pendingEntryNamed(ctx, input.name);
		if (waiting) {
			const same =
				waiting.patch.type === input.kind &&
				waiting.patch.body === drafted.body &&
				JSON.stringify(waiting.patch.aliases ?? []) === JSON.stringify(drafted.aliases);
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
			// Said on the card before anything else (guardrail 2).
			rationale: input.invented ? `${INVENTED[ctx.locale]} ${input.summary}` : input.summary,
			evidence,
			draft: `${input.name}\n${input.body}`,
			patch: { ...drafted, slug }
		});
		return { ...filed, entry: { name: input.name, kind: input.kind } };
	}
});
