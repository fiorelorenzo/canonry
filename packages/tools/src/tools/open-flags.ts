import {
	FLAG_RULES,
	evidenceEntityIds,
	withLiveNames,
	isRuleFlagEvidence,
	renderClaimLine,
	renderFlagReason,
	renderSource,
	type FlagLocale
} from '@canonry/canon';
import { wordPredicates } from '@canonry/lang';
import { z } from 'zod';
import { requireGm } from '../context.js';
import { findEntry } from '../queries/entries.js';
import { FlagStatementSchema, entryRefsById, pendingProposalRows } from '../queries/proposals.js';
import { EntryRefSchema, entryReference, pageInput } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

const FlagStatement = z.object({
	/** The entry the sentence is in, or for a claim that has no sentence the entry it is about, as it is
	 * named now; null if it has since been deleted. */
	entry: EntryRefSchema.nullable(),
	/** The sentence, quoted exactly as it was when the flag was raised; for a claim nobody wrote a
	 * sentence for, the claim as a line. */
	statement: z.string(),
	/** `[start, end)` in that entry's body at the time the flag was raised, which may have changed
	 * since. Null when there is no sentence. */
	span: z.object({ start: z.number().int(), end: z.number().int() }).nullable(),
	/** For a flag raised over claims: the claim as a line ("Aldric Vane "located in" Valdoria from session
	 * 2"). Null for a flag the model audit raised. */
	claim: z.string().nullable(),
	/** For a flag raised over claims: who said the claim (the GM, an accepted proposal or import, a
	 * reading of the text, a played session). Null for a flag the model audit raised. */
	saidBy: z.string().nullable()
});

export const openFlags = defineTool({
	name: 'open_flags',
	title: 'Open flags',
	description:
		'The questions the world has raised about itself that the GM has not answered yet, newest ' +
		'first: each is two claims or sentences that may not add up, quoted with the entries and ' +
		"spans, and a short reason. Two kinds, said in each flag's `source`: `rules`, raised by rules " +
		'over claims with no model (a one-valued predicate with two values at once, an entry in two ' +
		'places at one session, an entry that takes part in something after a claim that ends it, a ' +
		'claim that does not fit its predicate), which quotes both claims and the sentence each was read ' +
		'from when it has one; and `model_audit`, raised by a cheap model comparing sentences of related ' +
		'entries when one is edited. Neither looks at everything: the rules see only what has been ' +
		'written as claims, and the audit only the few pairs of sentences it was given. An empty list ' +
		'means no unanswered question has been raised, never that the canon is consistent, and a flag ' +
		'is a question, not a verdict. GM only: anyone else gets forbidden.',
	inputSchema: z.object({
		entry: entryReference.optional().describe('Only flags that have a sentence in this entry.'),
		...pageInput
	}),
	outputSchema: z.object({
		flags: z.array(
			z.object({
				id: z.uuid(),
				/** What raised it: `rules` over claims, or the `model_audit` over sentences. */
				source: z.enum(['rules', 'model_audit']),
				/** For a flag raised by rules: which one (`functional_overlap`, `two_places`, `two_holders`, `acts_after_end`, `domain_range`). Null for the audit's. */
				rule: z.enum(FLAG_RULES).nullable(),
				raisedAt: z.iso.datetime(),
				/** Why the two may disagree: in the caller's language for a flag raised by rules, and in
				 * the language the audit ran in for the model's. */
				reason: z.string(),
				/** The two claims or sentences, in the order they are read (one claim for a claim that does not fit its predicate). */
				statements: z.array(FlagStatement)
			})
		),
		hasMore: z.boolean()
	}),
	annotations: {
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	},
	scope: 'canon:read',
	async run(ctx, input) {
		requireGm(ctx, 'The list of open flags');
		let entryId: string | undefined;
		if (input.entry) {
			const found = await findEntry(ctx, input.entry);
			if (!found) throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
			entryId = found.id;
		}
		const rows = await pendingProposalRows(ctx.db, {
			universeId: ctx.universe.id,
			flags: true,
			entryId,
			offset: input.offset,
			limit: input.limit + 1
		});
		const page = rows.slice(0, input.limit);
		const parsed = page.map((row) => {
			if (row.trigger === 'rules') {
				if (!isRuleFlagEvidence(row.evidence)) {
					throw new ToolError('internal', `Flag ${row.id} has evidence that cannot be read.`);
				}
				return { kind: 'rules' as const, row, evidence: row.evidence };
			}
			const statements = z.array(FlagStatementSchema).safeParse(row.evidence);
			if (!statements.success) {
				throw new ToolError('internal', `Flag ${row.id} has evidence that cannot be read.`);
			}
			return { kind: 'audit' as const, row, statements: statements.data };
		});
		const refs = await entryRefsById(
			ctx.db,
			ctx.universe.id,
			parsed.flatMap((p) =>
				p.kind === 'rules' ? evidenceEntityIds(p.evidence) : p.statements.map((s) => s.entityId)
			)
		);
		const locale: FlagLocale = ctx.locale === 'it' ? 'it' : 'en';
		// A flag stores the names its claims had when it was raised; an entry renamed since is named as
		// it is now (one this universe no longer has keeps its stored name).
		const names = new Map([...refs].map(([id, ref]) => [id, ref.name]));
		return {
			flags: parsed.map((p) => {
				const base = { id: p.row.id, raisedAt: p.row.createdAt.toISOString() };
				if (p.kind === 'rules') {
					const evidence = wordPredicates(withLiveNames(p.evidence, names), locale);
					return {
						...base,
						source: 'rules' as const,
						rule: evidence.rule,
						reason: renderFlagReason(evidence, locale),
						statements: evidence.claims.map((c) => ({
							entry: refs.get(c.quote?.entityId ?? c.subject.id) ?? null,
							statement: c.quote?.text ?? renderClaimLine(c, locale),
							span: c.quote ? { start: c.quote.spanStart, end: c.quote.spanEnd } : null,
							claim: renderClaimLine(c, locale),
							saidBy: renderSource(c.sourceKind, locale)
						}))
					};
				}
				return {
					...base,
					source: 'model_audit' as const,
					rule: null,
					reason: p.row.rationale,
					statements: p.statements.map((s) => ({
						entry: refs.get(s.entityId) ?? null,
						statement: s.statement,
						span: { start: s.spanStart, end: s.spanEnd },
						claim: null,
						saidBy: null
					}))
				};
			}),
			hasMore: rows.length > input.limit
		};
	}
});
