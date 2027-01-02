/**
 * Issue #285 (decision O3): the client half of Ask, in one module because there are now
 * two places that stream an answer, the dedicated route and the floating panel the pill
 * expands into, and a second copy of this SSE loop would drift from the first the day
 * `ask/+server.ts` grows an event.
 *
 * The event payloads are parsed rather than asserted. They mirror `runAsk`'s own types
 * (`packages/copilot/src/ask.ts`) instead of importing them, because that package is
 * server-side and this subtree has no shared types module with it, and a mirror that is
 * only a cast drifts silently. Parsing means a renamed field shows up as a dropped event
 * rather than as `undefined` rendered into the page. `done` carries `credits`
 * too, which nothing here reads, and `answer` as it is kept, which replaces what streamed.
 *
 * Nothing here writes anything: the route keeps every answer itself (LOR-1985).
 */

// Apart from this module, which is loaded when a question is asked and not before (LOR-2282).
import type { AskDetailLevel } from './levels.ts';
export { ASK_DETAIL_LEVELS, stepLevel, type AskDetailLevel } from './levels.ts';

/** issue #380, decision R5: mirrors `AskHistoryTurn`/`AskContext` from
 * `packages/copilot/src/ask.ts` for the same reason every other type on this page does
 * (see this file's own header comment) - that package is server-side, and importing it
 * from here is the #197 mistake repeated. */
export interface AskHistoryTurn {
	role: 'gm' | 'loremaster';
	text: string;
}

export interface AskContext {
	kind: 'entry' | 'world';
	name: string;
	entityType?: string;
}

import type { AskDone, AskProposalEvent, AskProposalFailure, AskSource } from './events.ts';
export type {
	AskDone,
	AskProposalEvent,
	AskProposalFailure,
	AskSource,
	IndexedSource,
	OwnCanonSource
} from './events.ts';

export interface AskStreamHandlers {
	onSources?: (sources: AskSource[], followUps: string[]) => void;
	onToken?: (delta: string) => void;
	onProposal?: (proposal: AskProposalEvent) => void;
	onProposalFailure?: (failure: AskProposalFailure) => void;
	onDone?: (done: AskDone) => void;
	/** An `error` SSE event. The message is already in the reader's language: the server
	 * built it from its own catalogue, so no caller localises it a second time. */
	onError?: (message: string, reason: 'credits' | 'failed') => void;
}

/** The request never reached a stream at all (offline, 4xx, 5xx). Distinct from an
 * `error` event, which arrived over a stream that opened fine, so a caller can show its
 * own transport wording for the first and the server's message for the second. */
export class AskTransportError extends Error {
	constructor() {
		super('ask stream did not open');
		this.name = 'AskTransportError';
	}
}

/** The question never left: a file needed to read the answer could not be had. */
export class AskNotSent extends AskTransportError {}

/** The parsers of the stream's events and the library they are written with, fetched when the
 * field opens or a question is asked, whichever comes first (LOR-2282). */
export const loadEvents = () => import('./events.ts');

/**
 * Reads one Ask SSE body to completion, calling the handlers as events arrive. Split out
 * from `streamAsk` so the framing is testable without a network: an event can straddle a
 * chunk boundary, which is the one thing a hand-written SSE reader gets wrong, and the
 * only way to prove it does not is to feed it chunks that straddle.
 */
export async function consumeAskStream(
	body: ReadableStream<Uint8Array>,
	handlers: AskStreamHandlers
): Promise<void> {
	const parsing = loadEvents();
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	const { dispatch } = await parsing;
	for (;;) {
		const { value, done } = await reader.read();
		if (done) break;
		buffer += decoder.decode(value, { stream: true });
		const frames = buffer.split('\n\n');
		buffer = frames.pop() ?? '';
		for (const frame of frames) dispatch(frame, handlers);
	}
	// A body that ended without its trailing blank line still carries a whole event.
	if (buffer.trim().length > 0) dispatch(buffer, handlers);
}

export async function streamAsk(
	args: {
		universeSlug: string;
		question: string;
		detailLevel: AskDetailLevel;
		/** issue #380: oldest first, at most 6 entries - `streamAsk` sends whatever it is
		 * given as-is. The server clamps regardless (`ask/+server.ts`'s own
		 * `parseAskRequestBody`), so this is a courtesy against an oversized request body,
		 * never the enforcement point. */
		history?: AskHistoryTurn[];
		context?: AskContext | null;
		/** What the server keeps the turn under. */
		conversationId?: string;
		askedFromPath?: string;
	},
	handlers: AskStreamHandlers
): Promise<void> {
	// Before the question goes, which is what costs: an answer nobody can read is paid for too.
	await loadEvents()
		.then(({ dispatch }) => dispatch)
		.catch(() => {
			throw new AskNotSent();
		});
	const response = await fetch(`/w/${args.universeSlug}/ask`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			question: args.question,
			detailLevel: args.detailLevel,
			history: args.history,
			context: args.context,
			conversationId: args.conversationId,
			askedFromPath: args.askedFromPath
		})
	});
	if (!response.ok || !response.body) throw new AskTransportError();
	await consumeAskStream(response.body, handlers);
}
