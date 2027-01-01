/**
 * The conversation with the Loremaster, outside any component: his bar grown into it and the
 * Ask page draw the same one, and neither folding it nor a navigation loses it (R5). The server keeps every turn as it completes (#437, LOR-1985), so `turns` is a
 * view of the conversation and not its only copy; `conversationId` is what ties the kept rows
 * together, fresh whenever a new conversation starts.
 */
import type { Turn } from '#lib/ask/turns.ts';

export const quickAskState = $state({
	/** Whether the one field is open. */
	open: false,
	/** Counts the presses on a button that asks for the field (`openField`). */
	requested: 0,
	turns: [] as Turn[],
	conversationId: crypto.randomUUID() as string,
	/** What is written in the field and not sent yet. */
	draft: ''
});

/** Opens the one field wherever the page has it, with the keyboard in it. */
export function openField(): void {
	quickAskState.requested += 1;
}

/** A new conversation: nothing carried over, and its rows group under a new id. */
export function startConversation(): void {
	quickAskState.turns = [];
	quickAskState.conversationId = crypto.randomUUID();
}

/** Whose conversation the state holds, and in which world. Not state: nothing draws it. */
let scope: { userId: string; universeSlug: string | null } | null = null;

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
		quickAskState.draft = '';
	}
	if (userId === null) scope = null;
	else {
		const kept = changed ? null : (scope?.universeSlug ?? null);
		scope = { userId, universeSlug: universeSlug ?? kept };
	}
}

/** The GM deleted this conversation: if it is the one on screen, a new one starts. */
export function forgetConversation(conversationId: string): void {
	if (quickAskState.conversationId === conversationId) startConversation();
}
