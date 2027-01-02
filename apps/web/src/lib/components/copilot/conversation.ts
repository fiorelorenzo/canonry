/**
 * Asking (#380), for both places a conversation is drawn. The state is `quickAskState`; this is
 * what writes it. The server keeps each answer (LOR-1985).
 */
import { page } from '$app/state';
import { AskNotSent, streamAsk, type AskContext, type AskDetailLevel } from '#lib/ask/stream.ts';
import { buildHistory, newTurn, type Turn } from '#lib/ask/turns.ts';
import { refreshCredits } from '#lib/components/credits/refresh.ts';
import { refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
import { forgetUnasked, keepUnasked, quickAskState } from './quick-ask-state.svelte.ts';

export interface Asker {
	universeSlug: string;
	/** What the GM is looking at, or `null` on the Ask page. */
	context: AskContext | null;
	/** Shown when the request never reached the stream. */
	failedMessage: string;
	keepFailedMessage: string;
}

/** Takes up a conversation read back from the record, to go on with it. */
export function continueConversation(conversationId: string, turns: Turn[]): void {
	if (quickAskState.conversationId === conversationId) return;
	quickAskState.conversationId = conversationId;
	quickAskState.turns = turns;
}

export function isAsking(): boolean {
	return quickAskState.turns.some((turn) => turn.asking);
}

export async function ask(
	question: string,
	asker: Asker,
	detailLevel: AskDetailLevel = 'normal'
): Promise<void> {
	const q = question.trim();
	// One turn in flight at a time: a second would race the first's own fields.
	if (q.length === 0 || isAsking()) return;
	const history = buildHistory(quickAskState.turns);
	quickAskState.turns.push(newTurn(crypto.randomUUID(), q, detailLevel));
	// The pushed object is proxied, so it is read back once. The answer is written to it even if
	// the GM leaves the conversation before it ends.
	const turn = quickAskState.turns.at(-1)!;
	const conversationId = quickAskState.conversationId;
	let sent = true;
	try {
		await streamAsk(
			{
				universeSlug: asker.universeSlug,
				question: q,
				detailLevel,
				history,
				context: asker.context,
				conversationId,
				askedFromPath: page.url.pathname
			},
			{
				onSources: (sources) => {
					turn.sources = sources;
					turn.sourcesSeen = true;
				},
				onToken: (delta) => (turn.answer += delta),
				onProposal: (proposal) => (turn.proposals = [...turn.proposals, proposal]),
				onProposalFailure: (failure) =>
					(turn.proposalFailures = [...turn.proposalFailures, failure]),
				onDone: (done) => {
					turn.answer = done.answer ?? turn.answer;
					turn.generated = done.generated;
					turn.loss = done.loss;
					// Words that came and were not stored are said, so they can be copied out.
					if (done.exchangeId === null && turn.answer.trim().length > 0) {
						turn.keepError = asker.keepFailedMessage;
					}
					// Where the server kept it, unless the GM has moved to another conversation.
					if (done.conversationId && quickAskState.turns.includes(turn)) {
						quickAskState.conversationId = done.conversationId;
					}
				},
				onError: (message, reason) => (turn.failure = { reason, message })
			}
		);
	} catch (error) {
		sent = !(error instanceof AskNotSent);
		turn.failure = { reason: 'failed', message: asker.failedMessage };
	} finally {
		turn.asking = false;
	}
	const userId = (page.data?.user as { id: string } | null | undefined)?.id;
	if (userId) {
		if (!sent || turn.failure?.reason === 'credits') keepUnasked(userId, asker.universeSlug, q);
		else if (!turn.failure) forgetUnasked(userId, asker.universeSlug, q);
	}
	// The stream is no form, so nothing else reads the balance again.
	void refreshCredits();
	// A turn that drafted a proposal changed what waits, and no page load says so.
	if (turn.proposals.length > 0) void refreshLoremaster(asker.universeSlug);
}

/** Asks a turn that failed again, in its place. */
export function retry(turnId: string, asker: Asker): void {
	const turn = quickAskState.turns.find((candidate) => candidate.id === turnId);
	if (!turn || isAsking()) return;
	quickAskState.turns = quickAskState.turns.filter((candidate) => candidate.id !== turnId);
	void ask(turn.question, asker, turn.detailLevel);
}
