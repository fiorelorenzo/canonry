import type { Db } from '@canonry/db';
import type { ProposalOrigin, UniverseMemberRole } from '@canonry/db/schema';
import type { Embedder, Reranker } from '@canonry/indexing';
import type { Locale } from '@canonry/lang';
import { ToolError } from './tool.js';

/** Who is asking, as the transport authenticated them: a member of the universe and the role
 * they hold there (`universe_member.role`; the recorded owner is `owner`). A tool never
 * authenticates anyone and never reads a header or a token: the adapter resolves this and
 * checks the caller's scope against `ToolDefinition.scope` before it offers the tool. */
export interface Caller {
	userId: string;
	role: UniverseMemberRole;
}

/** Where a call came from, which a propose tool writes on every proposal it files
 * (`proposal.origin`, and the origin line of the card, guardrail 2): the Loremaster in the
 * product, `mcp:<client name>` for an assistant a GM connected (`mcpOrigin` of `@canonry/db/schema`
 * builds it), `import` for the import loop's own tools and `session` for the session pipeline's.
 * A `gm` origin is a person's own proposal and no tool files one. Read tools only carry it. */
export type ToolOrigin = Exclude<ProposalOrigin, 'gm'>;

/** A passage the caller itself holds and may be quoted as evidence: an import's document, a
 * session's transcript. A propose tool checks a `source` quote against `text` when the context
 * carries sources (`ToolContext.sources`), so a pipeline cannot cite what it was not given. */
export interface ToolSource {
	/** What the caller cites it by, together with `title`: a document path, a transcript id. */
	id: string;
	title: string;
	text: string;
}

/** The universe the call is about, already authorised for the caller by the adapter. Every
 * query a tool makes is scoped to `id`; a derived universe also reads its base universe's
 * indexed corpus through `baseUniverseId`. */
export interface ToolUniverse {
	id: string;
	baseUniverseId: string | null;
}

/** What `search_canon` needs to embed a question. Absent when the deployment has no embedder:
 * the tool then says its semantic leg did not run. */
export interface ToolRetrieval {
	embedder: Embedder;
	/** Orders what a search found (LOR-1894). Absent where there is no gateway to ask. */
	reranker?: Reranker | undefined;
}

/** Everything a tool may use: the database, the universe, the caller, the interface locale, and
 * nothing that belongs to a transport (no request, no response, no session). */
export interface ToolContext {
	db: Db;
	universe: ToolUniverse;
	caller: Caller;
	locale: Locale;
	origin: ToolOrigin;
	retrieval: ToolRetrieval | null;
	/** The passages this caller may cite as `source` evidence. Absent for a caller Canonry holds
	 * nothing of (the chat, an assistant over MCP, which quotes what its own user gave it): a quote
	 * of a source Canonry cannot read is stored as it is, marked not checked, and the card says so.
	 * Present (even empty) for a pipeline that was handed its sources: a `source` quote must then
	 * be in one of them. */
	sources?: readonly ToolSource[] | undefined;
	/** LOR-1314: set by a host whose call answers a message a person typed (Ask). A proposal then
	 * stores that message, verbatim, as its first evidence, a `source` item naming
	 * `REQUEST_SOURCE` stands for it, and its plan is an `ask` plan. */
	request?: ToolRequest | undefined;
}

export interface ToolRequest {
	/** The person's own message. */
	text: string;
	/** What the host's model was given to read so far, when the host can tell all of it, so a
	 * proposal is kept only for what its writer saw (LOR-1979). */
	given?(): readonly string[] | undefined;
	/** The person asked only to add: an edit that drops something the entry said is refused
	 * (LOR-1976). */
	addOnly?: boolean;
	/** Added to the rationale when no sentence of an entry backs the proposal (guardrail 3). */
	uncitedNote: string;
	/** Whether a sentence quoted from the entry `entryName` may stand as evidence for a proposal
	 * whose text is `draft`. */
	cites(entryName: string, draft: string): boolean;
	/** What the person is charged for the proposal, recorded on its plan. The host charges it. */
	credits: number;
	/** Called before a proposal is written, and not for one already waiting: a host refuses here
	 * what it cannot charge. */
	beforeFiling?(): Promise<void>;
}

/**
 * **The GM-only rule** (guardrails 6 and 1; the one place it is decided):
 *
 * - **`gm`**: the universe's owner and its editors. They see their whole canon: every entry,
 *   `gm_only` ones and `:::secret` / `:::gmnote` blocks included, every active claim, and the
 *   review queue (pending proposals and audit flags).
 * - **`table`**: everyone else, which today is a `viewer` member and tomorrow any context that is
 *   not the GM. They see exactly what the players' wiki shows and nothing more: an entry that is
 *   not `gm_only`, in full only once a confirmed revelation exists for it (an unrevealed one is a
 *   name and a shipped kind, the E7 gap page), its body with secrets and GM notes stripped, a claim
 *   only when it is itself revealed, neither end is `gm_only`, its evidence is not in a fence and
 *   its source entry is not `gm_only`. The review queue is not theirs at all (`forbidden`). A
 *   `gm_only` entry answers `not_found`, never `forbidden`, so a probe cannot learn it exists.
 *
 * A viewer is deliberately on the `table` side even though the web app lets a viewer read the GM's
 * wiki: this layer also serves assistants that send what they read to a third party, and "read
 * only" is not the same promise as "may see the GM's secrets". Relaxing it is one line, here.
 */
export type Audience = 'gm' | 'table';

export function audienceOf(caller: Caller): Audience {
	return caller.role === 'owner' || caller.role === 'editor' ? 'gm' : 'table';
}

/** For what only the GM side has: the review queue. A `table` caller is told it is not for
 * them, which is the truth and reveals nothing (it is the same for every universe). */
export function requireGm(ctx: ToolContext, what: string): void {
	if (audienceOf(ctx.caller) !== 'gm') {
		throw new ToolError('forbidden', `${what} is only available to the GM of this world.`);
	}
}
