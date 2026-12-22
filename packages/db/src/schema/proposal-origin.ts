import type { ProposalTrigger } from './enums.js';

// LOR-1313, design "Guardrails over MCP" (2): a proposal records where it came from, and the card
// shows it. The trigger says which mode of the product produced it (a save, an audit, Ask, a
// tool call); the origin says who: the Loremaster (Canonry's own copilot), an import's loop, a
// played session's pipeline, or an assistant the GM connected over MCP, named by the client
// (`mcp:<client name>`). A GM's own proposal (a predicate they wrote on the relations page, no
// model anywhere) is `gm`, because calling it `loremaster` would credit a model with a person's
// work (guardrail 2 is the promise that AI text is told apart from the rest).
//
// Pure and free of drizzle's table types, like `claim-rules.ts`, so a component can import it.
// `proposal_origin_shape` (migration 0006) is the database's twin of `isProposalOrigin`, and
// `proposal-origin.test.ts` walks the two against each other.

// `rules` (LOR-1306) is a constraint flag the rule engine raised over claims: no model wrote it and
// nobody typed it, so it is neither of the others, and the card says so.
export const PROPOSAL_ORIGIN_KINDS = ['loremaster', 'import', 'session', 'gm', 'rules'] as const;
export type ProposalOriginKind = (typeof PROPOSAL_ORIGIN_KINDS)[number];

/** `mcp:` and the name the client gave itself when it was connected. */
export type McpProposalOrigin = `mcp:${string}`;
export type ProposalOrigin = ProposalOriginKind | McpProposalOrigin;

/** The longest client name an origin carries (`proposal_origin_shape`). */
export const MAX_MCP_CLIENT_NAME_LENGTH = 100;

/** `proposal.model_id` of a table note: the GM's own words captured at the table, with no
 * model. */
export const VERBATIM_CAPTURE_MODEL_ID = 'none (verbatim capture)';

/** `proposal.model_id` of what a table action fills in from a template: the empty NPC and the
 * new place, where no model ran either. */
export const SCAFFOLD_MODEL_ID = 'none (deterministic scaffold)';

/** `proposal.model_id` of an import a parser read, with the world's generation off: the text is
 * the GM's own notes as written, so what is accepted from it is stored as the GM's (B199). */
export const PARSED_IMPORT_MODEL_ID = 'none (import parser)';

/** `proposal.model_id` of an entry made from a name the GM typed and confirmed in a chip
 * (LOR-1257): no model, and the sentence is theirs, so what is accepted from it is too. */
export const TYPED_NAME_MODEL_ID = 'none (typed name)';

/** The origin a screen shows. A proposal no model wrote is the GM's whatever its row says:
 * rows written before their writer said `gm` carry the `loremaster` default, and they are
 * recognised by the model id (guardrail 2, RD3). */
export function authoredOrigin(origin: string, modelId: string | null): string {
	return modelId === VERBATIM_CAPTURE_MODEL_ID ||
		modelId === SCAFFOLD_MODEL_ID ||
		modelId === TYPED_NAME_MODEL_ID ||
		modelId === PARSED_IMPORT_MODEL_ID
		? 'gm'
		: origin;
}

const MCP_PREFIX = 'mcp:';

/** What a client name may not contain, the same set as `proposal_origin_shape`'s regex: C0 and C1
 * controls and DEL (`[[:cntrl:]]`) and the invisible format characters that reorder or hide text
 * (soft hyphen, Arabic letter mark, zero-width and bidi marks and isolates, the BOM). `mcpOrigin`
 * removes a wider set, every format character, so what it builds is always accepted. */
const UNSHOWABLE =
	/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/;

/** The origin of a call from an MCP client called `clientName`. The name is the client's own
 * word, so it is trimmed, folded to one line and cut to length; a client with no name at all is
 * called `unknown`, which is still honest (it says an assistant, and not which). */
export function mcpOrigin(clientName: string): McpProposalOrigin {
	// Format characters (a bidi override, a zero-width joiner) are removed and control characters
	// become a space, so the name is one line the card can show without it reordering around it.
	const name = clientName
		.replace(/\p{Cf}+/gu, '')
		.replace(/\p{Cc}+/gu, ' ')
		.trim();
	const cut = Array.from(name.replace(/\s+/g, ' '))
		.slice(0, MAX_MCP_CLIENT_NAME_LENGTH)
		.join('')
		.trimEnd();
	return `${MCP_PREFIX}${cut === '' ? 'unknown' : cut}`;
}

/** Whether `value` is an origin a proposal may carry. */
export function isProposalOrigin(value: unknown): value is ProposalOrigin {
	if (typeof value !== 'string') return false;
	if ((PROPOSAL_ORIGIN_KINDS as readonly string[]).includes(value)) return true;
	if (!value.startsWith(MCP_PREFIX)) return false;
	const name = value.slice(MCP_PREFIX.length);
	return (
		name.length > 0 &&
		Array.from(name).length <= MAX_MCP_CLIENT_NAME_LENGTH &&
		!name.startsWith(' ') &&
		!name.endsWith(' ') &&
		!UNSHOWABLE.test(name)
	);
}

/** The origin a proposal written by `trigger` has when its writer says nothing: an import is an
 * import, a predicate the GM typed is theirs, and everything else is the Loremaster, which is what
 * every writer before this column was. A tool call always says its own. */
export function defaultProposalOrigin(trigger: ProposalTrigger): ProposalOrigin {
	if (trigger === 'import') return 'import';
	if (trigger === 'manual') return 'gm';
	if (trigger === 'rules') return 'rules';
	return 'loremaster';
}

/** The client's name of an `mcp:` origin, or null for any other. */
export function mcpClientOf(origin: string): string | null {
	return origin.startsWith(MCP_PREFIX) ? origin.slice(MCP_PREFIX.length) : null;
}
