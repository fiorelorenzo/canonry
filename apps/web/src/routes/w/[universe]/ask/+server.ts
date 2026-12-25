/**
 * SSE endpoint for Ask (issues #53/#60, SPEC.md §5). A raw POST skips the layout's own
 * `load`, so membership is re-checked here exactly like every other write-adjacent
 * endpoint under this universe (media/generate/+server.ts's own comment on the pattern).
 *
 * Sources are always resolved and sent before any answer text - `runAsk` itself already
 * guarantees this (both retrieval layers finish before the answer stream starts), and the
 * `sources` SSE event is emitted first here too, so a client that renders on event arrival
 * can never show an answer with nothing beside it, not even for one frame.
 *
 * LOR-1972: a reader that goes away does not stop the run. The answer finishes, is charged as
 * any other, and is kept in the conversation here, since the page that would have kept it is
 * gone.
 */
import { error } from '@sveltejs/kit';
import { InsufficientCreditsError, keepAnswer, universeAccessBySlug } from '@canonry/db';
import {
	clampAskHistory,
	runAsk,
	type AskContext,
	type AskDetailLevel,
	type AskHistoryTurn
} from '@canonry/copilot';
import { z } from 'zod';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { ownKeyMessage } from '#lib/server/own-key.ts';
import { db } from '#lib/server/db.ts';
import {
	identityGateway,
	modelFactory,
	queryEmbedderFor,
	rerankerFor
} from '#lib/server/copilot.ts';
import { recordTurnLoss } from '#lib/server/ask/turn-loss.ts';
import { answeringModel } from '#lib/server/ask/answering-model.ts';
import { keepRequestSchema } from '#lib/server/ask/keep-request.ts';
import { memberMay } from '#lib/server/member-limit.ts';
import { keepSourcePayload } from '#lib/ask/stream.ts';
import { MAX_CONTEXT_CHARS, MAX_QUESTION_CHARS } from '#lib/bounds.ts';
import type { RequestHandler } from './$types';

const DETAIL_LEVELS: readonly AskDetailLevel[] = ['1_line', 'short', 'normal', 'detailed', 'full'];

function isDetailLevel(value: unknown): value is AskDetailLevel {
	return typeof value === 'string' && (DETAIL_LEVELS as readonly string[]).includes(value);
}

// issue #380, decision R5: shape only. `clampAskHistory` - imported from `@canonry/copilot`,
// the same package that owns `MAX_HISTORY_TURNS`/`MAX_HISTORY_TURN_CHARS` and the token
// arithmetic behind them - does the actual capping and truncating in `parseAskRequestBody`
// below. A turn that is merely long is never a validation failure here, only something
// this route trims before it reaches `runAsk`.
const askHistoryTurnSchema = z.object({
	role: z.enum(['gm', 'loremaster']),
	text: z.string()
});

const askContextSchema = z
	.object({
		kind: z.enum(['entry', 'world']),
		name: z.string().transform((name) => name.slice(0, MAX_CONTEXT_CHARS)),
		entityType: z
			.string()
			.transform((type) => type.slice(0, MAX_CONTEXT_CHARS))
			.optional()
	})
	.nullable();

export interface ParsedAskRequest {
	question: string;
	detailLevel: AskDetailLevel;
	history: AskHistoryTurn[];
	context: AskContext | null;
	/** What the turn is kept under when the page that asked is gone before it ends. */
	conversationId?: string | undefined;
	askedFromPath?: string | undefined;
}

/**
 * issue #380: `history` and `context` are validated by the Zod schemas above, then clamped
 * rather than rejected - a GM an hour into a session eventually sends more than six turns,
 * and that is an ordinary request, not a malformed one. Both fields fail *open* on a shape
 * Zod itself rejects (an unrecognised `role`, a `kind` that is neither `entry` nor `world`)
 * rather than 400ing the whole ask: the same forgiving treatment `detailLevel` already gets
 * below when it is not one of the five real levels - a client-side bug in a decoration (the
 * transcript, the context line) should never cost the GM their actual question.
 *
 * Exported (with the `_` prefix SvelteKit requires on a `+server.ts` export that is not a
 * method handler - anything else fails the framework's own build-time export check), and
 * free of `request`/`db`, so this route's own schema tests can exercise it directly,
 * without a live database or a real POST.
 */
export function _parseAskRequestBody(body: unknown): ParsedAskRequest | null {
	const question =
		body && typeof body === 'object' && 'question' in body && typeof body.question === 'string'
			? body.question.trim()
			: '';
	if (question.length === 0) return null;

	const detailLevel =
		body && typeof body === 'object' && 'detailLevel' in body && isDetailLevel(body.detailLevel)
			? body.detailLevel
			: 'normal';

	const rawHistory =
		body && typeof body === 'object' && 'history' in body ? body.history : undefined;
	const parsedHistory = z.array(askHistoryTurnSchema).safeParse(rawHistory);
	// oldest-first is the wire contract, so "drop the oldest, truncate what is kept" is
	// `clampAskHistory` itself - never re-derived here, or the two enforcement sites drift.
	const history = clampAskHistory(parsedHistory.success ? parsedHistory.data : []);

	const rawContext = body && typeof body === 'object' && 'context' in body ? body.context : null;
	const parsedContext = askContextSchema.safeParse(rawContext);
	const context = parsedContext.success ? parsedContext.data : null;

	const record = keepRequestSchema
		.pick({ conversationId: true, askedFromPath: true })
		.partial()
		.safeParse(body);

	return { question, detailLevel, history, context, ...(record.success ? record.data : {}) };
}

/** What a question that failed tells the GM: that the credits ran out, or that it failed.
 * The error's own words stay on the server: they are English, and some name the account. */
export function _askFailure(
	err: unknown,
	locale: Locale
): { reason: 'credits' | 'failed'; message: string } {
	const t = messages(locale).universe.ask;
	if (err instanceof InsufficientCreditsError) {
		return { reason: 'credits', message: t.noCredits.title };
	}
	// LOR-1695: the reader's own key failed, and the answer says so.
	const ownKey = ownKeyMessage(locale, err);
	if (ownKey) return { reason: 'failed', message: ownKey };
	return { reason: 'failed', message: t.askFailed };
}

export const POST: RequestHandler = async ({ request, params, locals }) => {
	if (!locals.user) error(404, `no universe called "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `no universe called "${params.universe}"`);

	const parsed = _parseAskRequestBody(await request.json());
	if (!parsed) error(400, messages(locals.locale).universe.ask.questionRequired);
	const { question, detailLevel, history, context } = parsed;

	// Refused in the stream, so the panel says why in the reader's own language.
	const limits = messages(locals.locale).limits;
	const refusal =
		question.length > MAX_QUESTION_CHARS
			? limits.tooLong(MAX_QUESTION_CHARS)
			: // The search behind an answer is free, so it is bounded on its own.
				!memberMay('ask', locals.user.id)
				? limits.tooFast
				: null;

	const encoder = new TextEncoder();
	/** The reader closed the stream: nothing more can be written to it. */
	let gone = false;
	const send = (
		controller: ReadableStreamDefaultController<Uint8Array>,
		event: string,
		data: unknown
	) => {
		if (gone) return;
		controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
	};

	const stream = new ReadableStream<Uint8Array>({
		cancel() {
			gone = true;
		},
		async start(controller) {
			if (refusal) {
				send(controller, 'error', { reason: 'failed', message: refusal });
				controller.close();
				return;
			}
			try {
				const result = await runAsk({
					db: conn,
					userId: locals.user!.id,
					universeId: access.universe.id,
					// SPEC.md §17: the answer comes back in the reader's language whatever language the
					// canon it cites is written in, and the quoted sources stay in theirs.
					locale: locals.locale,
					question,
					detailLevel,
					history,
					context,
					embedder: queryEmbedderFor(locals.user!.id, access.universe.id),
					reranker: rerankerFor(locals.user!.id, access.universe.id),
					modelFactory,
					gateway: identityGateway,
					onSources: (sources, followUps) => {
						send(controller, 'sources', { sources, followUps });
					},
					onToken: (delta) => {
						send(controller, 'token', { delta });
					},
					onProposal: (proposal) => {
						send(controller, 'proposal', proposal);
					},
					onProposalFailure: (failure) => {
						send(controller, 'proposal_failed', failure);
					}
				});
				if (gone) {
					if (result.answer.trim().length > 0) {
						await keepAnswer(conn, {
							universeId: access.universe.id,
							keptBy: locals.user!.id,
							question,
							answer: result.answer,
							detailLevel,
							locale: locals.locale,
							askedFromPath: parsed.askedFromPath ?? `/w/${params.universe}/ask`,
							conversationId: parsed.conversationId,
							...(await answeringModel(conn, access.universe.aiEnabled)),
							loss: result.loss ?? { truncated: false, lostProposals: 0 },
							sources: keepSourcePayload(result.sources)
						});
					}
					return;
				}
				// Issue #570: no provider and no model id. They fed the keep card's guardrail 5
				// sentence, "<provider> wrote the answer from your own canon" (#290); T10 (#464)
				// deleted that card, and #354 settled that the disclosure is a standing line read
				// before anything is asked rather than a claim about one answer, with the privacy
				// page as the honest place to name a provider. Nothing rendered either field, so
				// each generated answer was paying for a second `model_config` read - `runAsk`
				// resolves `premium` itself on the branch that calls a model - to put two strings
				// on the wire that only looked like the input to a sentence somebody might restore.
				send(controller, 'done', {
					answer: result.answer,
					generated: result.generated,
					credits: result.credits,
					// issue #678: what the turn could not finish, or null when it finished.
					// `done` rather than an event of its own, because it is a property of the
					// settled turn: nothing can know a turn was cut off until it ends.
					loss: result.loss,
					// issue #699: the same fact, filed server-side under an opaque id so the keep
					// that follows can store it without the client being the one that says whether
					// the answer was complete. `loss` above is what the panel paints now; this is
					// what the record is written from. See `#lib/server/ask/turn-loss.ts`.
					turnId: recordTurnLoss(locals.user!.id, result.loss)
				});
			} catch (err) {
				const failure = _askFailure(err, locals.locale);
				if (failure.reason === 'failed') console.error('ask failed', err);
				send(controller, 'error', failure);
			} finally {
				if (!gone) controller.close();
			}
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache',
			Connection: 'keep-alive'
		}
	});
};

export const GET: RequestHandler = ({ locals }) =>
	Response.json({ error: messages(locals.locale).universe.ask.methodNotAllowed }, { status: 405 });
