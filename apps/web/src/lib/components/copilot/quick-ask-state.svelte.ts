/**
 * The conversation with the Loremaster, outside any component: the pane beside a page and the
 * Ask page at full width draw the same one, the phone's top bar opens the pane, and a
 * navigation changes neither (R5). Every turn is kept as it completes (#437), so `turns` is a
 * view of the conversation and not its only copy; `conversationId` is what ties the kept rows
 * together, fresh whenever a new conversation starts.
 */
import type { AskDetailLevel } from '#lib/ask/stream.ts';
import type { Turn } from '#lib/ask/turns.ts';

export const quickAskState = $state({
	/** Whether the pane beside the page is open. */
	open: false,
	turns: [] as Turn[],
	conversationId: crypto.randomUUID() as string,
	/** C8's five levels, chosen beside the composer. */
	detailLevel: 'normal' as AskDetailLevel,
	/** Set by the palette's typed question (#531): the pane opens and asks it, and clears it. */
	pendingQuestion: null as string | null
});

/** A new conversation: nothing carried over, and its rows group under a new id. */
export function startConversation(): void {
	quickAskState.turns = [];
	quickAskState.conversationId = crypto.randomUUID();
	quickAskState.detailLevel = 'normal';
}

/** Whose conversation the state holds, and in which world. Not state: nothing draws it. */
let scope: { userId: string; universeSlug: string | null } | null = null;

/** Who is signed in here, as far as the conversation knows. */
export function currentAccount(): string | null {
	return scope?.userId ?? null;
}

/** The state is one per tab, so it is emptied when the account or the world under it changes:
 * another world must not be shown this one's answers, nor be sent them as history. A page of
 * no world, such as the account's, changes nothing. */
export function scopeConversation(userId: string | null, universeSlug: string | null): void {
	const changed =
		scope !== null &&
		(scope.userId !== userId ||
			(universeSlug !== null &&
				scope.universeSlug !== null &&
				scope.universeSlug !== universeSlug));
	if (changed) {
		startConversation();
		quickAskState.open = false;
		quickAskState.pendingQuestion = null;
	}
	if (userId === null) scope = null;
	else {
		const kept = changed ? null : (scope?.universeSlug ?? null);
		scope = { userId, universeSlug: universeSlug ?? kept };
	}
}

/** Conversations the GM deleted here: an answer still on its way is not written back. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing draws it
const forgotten = new Set<string>();

export function forgetConversation(conversationId: string): void {
	forgotten.add(conversationId);
	if (quickAskState.conversationId === conversationId) startConversation();
}

export function isForgotten(conversationId: string): boolean {
	return forgotten.has(conversationId);
}
