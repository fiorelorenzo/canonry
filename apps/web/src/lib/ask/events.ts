/** The events of Ask's stream, parsed (see `stream.ts`, which loads this when it is needed). */
import { z } from 'zod';
import type { AskStreamHandlers } from './stream.ts';

/** Issue #535: a citation is a sentence with its entry. `statement` is the whole of it and
 * arrives display-ready - `packages/copilot`'s `searchOwnCanon` draws it from one side of a
 * `:::secret` fence and strips `[[mention]]` syntax before it is sent, so nothing here has
 * to remember to clean it.
 *
 * No `score`, and no `spanStart`/`spanEnd`. The score is the confidence figure guardrail 3
 * and D6 both refuse, and a field on the wire is a field a component can render; the spans
 * were never read by anything and would be wrong against a stripped statement anyway. */
const ownCanonSourceSchema = z.object({
	kind: z.literal('own_canon'),
	entityId: z.string(),
	entityName: z.string(),
	entitySlug: z.string(),
	statement: z.string()
});

/** SPEC.md §7: `attribution` and `licence` are shown on every answer this source appears
 * in, a legal requirement rather than a nicety, which is why they are required here.
 *
 * Issue #535: `statement` is the one sentence of `text` the question touched, and it is
 * what the footer quotes; `text` is the whole retrieved chunk, which only the model sees.
 * The kept record stores `statement` too, so a stored citation is a sentence rather than
 * the paragraph it came out of. */
const indexedSourceSchema = z.object({
	kind: z.literal('indexed'),
	dataSourceId: z.string(),
	pageTitle: z.string(),
	breadcrumb: z.string(),
	url: z.string(),
	text: z.string(),
	statement: z.string(),
	attribution: z.string(),
	licence: z.string().nullable(),
	licenceUrl: z.string().nullable()
});

/** LOR-2090: one of the GM's rules pages. */
const rulesPageSourceSchema = z.object({
	kind: z.literal('rules_page'),
	pageId: z.string(),
	pageTitle: z.string(),
	statement: z.string()
});

const askSourceSchema = z.discriminatedUnion('kind', [
	ownCanonSourceSchema,
	rulesPageSourceSchema,
	indexedSourceSchema
]);

/** issue #256: a proposal `runAsk` drafted from a tool call the model made. */
const askProposalSchema = z.object({
	proposalId: z.string(),
	planId: z.string().nullable(),
	kind: z.enum(['draft_entity', 'update']),
	redirected: z.boolean(),
	entityName: z.string(),
	entitySlug: z.string(),
	summary: z.string()
});

/** issue #256: a tool call whose drafting call failed, rendered without depending on the
 * model narrating its own failure. */
const askProposalFailureSchema = z.object({
	tool: z.enum(['entry_propose', 'entry_edit_propose']),
	message: z.string()
});

const sourcesEventSchema = z.object({
	sources: z.array(askSourceSchema),
	followUps: z.array(z.string())
});
const tokenEventSchema = z.object({ delta: z.string() });
/** Issue #570: `provider` and `modelId` used to ride along for the keep card's guardrail 5
 * sentence; T10 (#464) deleted the card and no surface has read either field since, so the
 * route stopped resolving them. `credits` still arrives on the wire and is parsed away here:
 * zod strips what this schema does not name. Issue #678 adds the second field a surface does read, `loss`. */
const doneEventSchema = z.object({
	/** The answer as it is kept, which what streamed may have gone beyond. */
	answer: z.string().optional(),
	generated: z.boolean(),
	/** issue #678: what the turn could not finish. Optional rather than required so a
	 * `done` frame from a server that predates this field still parses as a settled turn
	 * rather than being dropped, which would leave the panel spinning. */
	loss: z
		.object({ truncated: z.boolean(), lostProposals: z.number() })
		.nullish()
		.transform((value) => value ?? null),
	/** LOR-1985: the conversation the turn is kept in, and its record; `null` when nothing was
	 * kept. Optional, like `loss`, for a server from before it. */
	conversationId: z.string().optional(),
	exchangeId: z.string().nullable().optional()
});
const errorEventSchema = z.object({
	message: z.string(),
	/** Why: the credits ran out, which has a way forward of its own, or anything else. */
	reason: z.enum(['credits', 'failed']).catch('failed')
});

export type OwnCanonSource = z.infer<typeof ownCanonSourceSchema>;
export type IndexedSource = z.infer<typeof indexedSourceSchema>;
export type AskSource = z.infer<typeof askSourceSchema>;
export type AskProposalEvent = z.infer<typeof askProposalSchema>;
export type AskProposalFailure = z.infer<typeof askProposalFailureSchema>;
export type AskDone = z.infer<typeof doneEventSchema>;

export function dispatch(frame: string, handlers: AskStreamHandlers): void {
	const lines = frame.split('\n');
	const eventLine = lines.find((line) => line.startsWith('event: '));
	const dataLine = lines.find((line) => line.startsWith('data: '));
	if (!eventLine || !dataLine) return;
	const name = eventLine.slice('event: '.length);
	let raw: unknown;
	try {
		raw = JSON.parse(dataLine.slice('data: '.length));
	} catch {
		return;
	}
	if (name === 'sources') {
		const parsed = sourcesEventSchema.safeParse(raw);
		if (parsed.success) handlers.onSources?.(parsed.data.sources, parsed.data.followUps);
	} else if (name === 'token') {
		const parsed = tokenEventSchema.safeParse(raw);
		if (parsed.success) handlers.onToken?.(parsed.data.delta);
	} else if (name === 'proposal') {
		const parsed = askProposalSchema.safeParse(raw);
		if (parsed.success) handlers.onProposal?.(parsed.data);
	} else if (name === 'proposal_failed') {
		const parsed = askProposalFailureSchema.safeParse(raw);
		if (parsed.success) handlers.onProposalFailure?.(parsed.data);
	} else if (name === 'done') {
		const parsed = doneEventSchema.safeParse(raw);
		if (parsed.success) handlers.onDone?.(parsed.data);
	} else if (name === 'error') {
		const parsed = errorEventSchema.safeParse(raw);
		if (parsed.success) handlers.onError?.(parsed.data.message, parsed.data.reason);
	}
}
