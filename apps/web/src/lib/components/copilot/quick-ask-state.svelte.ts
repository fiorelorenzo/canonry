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
