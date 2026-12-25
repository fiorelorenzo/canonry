/**
 * Asking and keeping (#380, #437), for both places a conversation is drawn. The state is
 * `quickAskState`; this is what writes it.
 */
import { page } from '$app/state';
import { keepAnswer, streamAsk, type AskContext } from '#lib/ask/stream.ts';
import { buildHistory, newTurn, type Turn } from '#lib/ask/turns.ts';
import { refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
import { currentAccount, isForgotten, quickAskState } from './quick-ask-state.svelte.ts';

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

export async function ask(question: string, asker: Asker): Promise<void> {
	const q = question.trim();
	// One turn in flight at a time: a second would race the first's own fields.
	if (q.length === 0 || isAsking()) return;
	const history = buildHistory(quickAskState.turns);
	quickAskState.turns.push(newTurn(crypto.randomUUID(), q, quickAskState.detailLevel));
	// The pushed object is proxied, so it is read back once. The answer is written to it, and
	// kept, even if the GM leaves the conversation before it ends: it was asked and paid for.
	const turn = quickAskState.turns.at(-1)!;
	const conversationId = quickAskState.conversationId;
	// Whoever is signed in when the answer ends may not be who asked: it is theirs or nobody's.
	const account = currentAccount();
	try {
		await streamAsk(
			{
				universeSlug: asker.universeSlug,
				question: q,
				detailLevel: quickAskState.detailLevel,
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
					turn.generated = done.generated;
					turn.loss = done.loss;
					turn.lossId = done.turnId;
				},
				onError: (message, reason) => (turn.failure = { reason, message })
			}
		);
	} catch {
		turn.failure = { reason: 'failed', message: asker.failedMessage };
	} finally {
		turn.asking = false;
	}
	// A turn that drafted a proposal changed what waits, and no page load says so.
	if (turn.proposals.length > 0) void refreshLoremaster(asker.universeSlug);
	// Fire and forget (#437): a slow or failed write holds nothing up.
	if (!isForgotten(conversationId) && currentAccount() === account) {
		void keep(turn, conversationId, asker);
	}
}

/** Asks a turn that failed again, in its place. */
export function retry(turnId: string, asker: Asker): void {
	const turn = quickAskState.turns.find((candidate) => candidate.id === turnId);
	if (!turn || isAsking()) return;
	quickAskState.turns = quickAskState.turns.filter((candidate) => candidate.id !== turnId);
	void ask(turn.question, asker);
}

async function keep(turn: Turn, conversationId: string, asker: Asker): Promise<void> {
	// A turn with no answer, or cut off by a failure, is not a record of anything.
	if (turn.keeping || turn.keptId !== null || turn.answer.length === 0 || turn.failure) return;
	turn.keeping = true;
	turn.keepError = null;
	try {
		turn.keptId = await keepAnswer({
			universeSlug: asker.universeSlug,
			question: turn.question,
			answer: turn.answer,
			detailLevel: turn.detailLevel,
			askedFromPath: page.url.pathname,
			sources: turn.sources,
			conversationId,
			turnId: turn.lossId
		});
	} catch {
		turn.keepError = asker.keepFailedMessage;
	} finally {
		turn.keeping = false;
	}
}
