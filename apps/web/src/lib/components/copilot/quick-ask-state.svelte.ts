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
	/** What the conversation is called, once the record has said so. */
	name: null as string | null,
	/** What is written in the field and not sent yet. */
	draft: ''
});

/** A question refused for credits outlives the page: the way to the plans may leave the app. */
const unaskedKey = (userId: string, universeSlug: string) =>
	`canonry:unasked:${userId}:${universeSlug}`;

/** Puts a refused question back in the box, and keeps it while the tab lives. */
export function keepUnasked(userId: string, universeSlug: string, question: string): void {
	if (quickAskState.draft.trim() === '') quickAskState.draft = question;
	globalThis.sessionStorage?.setItem(unaskedKey(userId, universeSlug), question);
}

/** The question was answered: it is no longer waiting anywhere. */
export function forgetUnasked(userId: string, universeSlug: string, question: string): void {
	if (globalThis.sessionStorage?.getItem(unaskedKey(userId, universeSlug)) !== question) return;
	globalThis.sessionStorage?.removeItem(unaskedKey(userId, universeSlug));
	if (quickAskState.draft === question) quickAskState.draft = '';
}

/** Opens the one field wherever the page has it, with the keyboard in it. */
export function openField(): void {
	quickAskState.requested += 1;
}

/** A new conversation: nothing carried over, and its rows group under a new id. */
export function startConversation(): void {
	quickAskState.turns = [];
	quickAskState.name = null;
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
		// A world just come into, on a fresh load too, gets back what it could not ask.
		if (universeSlug !== null && universeSlug !== kept && quickAskState.draft === '') {
			quickAskState.draft =
				globalThis.sessionStorage?.getItem(unaskedKey(userId, universeSlug)) ?? '';
		}
		scope = { userId, universeSlug: universeSlug ?? kept };
	}
}

/** The GM deleted this conversation: if it is the one on screen, a new one starts. */
export function forgetConversation(conversationId: string): void {
	if (quickAskState.conversationId === conversationId) startConversation();
}
