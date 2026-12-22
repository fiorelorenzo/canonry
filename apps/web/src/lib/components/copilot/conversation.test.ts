import { afterEach, describe, expect, it, vi } from 'vitest';
import { ask } from './conversation.ts';
import {
	forgetConversation,
	quickAskState,
	scopeConversation,
	startConversation
} from './quick-ask-state.svelte.ts';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/w/valdoria') } }));
vi.mock('#lib/components/loremaster/signals.svelte.ts', () => ({
	refreshLoremaster: vi.fn()
}));

const asker = { universeSlug: 'valdoria', context: null, failedMessage: '', keepFailedMessage: '' };

/** An answer that arrives only when told to, and a record of what was kept. */
function server() {
	const kept: { conversationId: string; answer: string }[] = [];
	let finish: () => void = () => {};
	vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
		if (url.endsWith('/keep')) {
			kept.push(JSON.parse(init.body));
			return new Response('{"id":"k1"}', { status: 201 });
		}
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				finish = () => {
					const events =
						'event: token\ndata: {"delta":"The captain."}\n\n' +
						'event: done\ndata: {"generated":true}\n\n';
					controller.enqueue(new TextEncoder().encode(events));
					controller.close();
				};
			}
		});
		return new Response(body);
	});
	return { kept, finish: () => finish() };
}

describe('an answer still on its way when the conversation is left', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('is kept, under the conversation it was asked in', async () => {
		const { kept, finish } = server();
		startConversation();
		const asked = quickAskState.conversationId;
		const answering = ask('Who was Aldric?', asker);
		startConversation();
		finish();
		await answering;
		await vi.waitFor(() => expect(kept).toHaveLength(1));
		expect(kept[0]).toMatchObject({ conversationId: asked, answer: 'The captain.' });
		expect(quickAskState.turns).toEqual([]);
	});

	it('is not written back into a conversation the GM deleted meanwhile', async () => {
		const { kept, finish } = server();
		startConversation();
		const answering = ask('Who was Aldric?', asker);
		forgetConversation(quickAskState.conversationId);
		finish();
		await answering;
		expect(kept).toEqual([]);
	});

	it('is not kept once the account it was asked by has gone', async () => {
		const { kept, finish } = server();
		scopeConversation('gm', 'valdoria');
		const answering = ask('Who was Aldric?', asker);
		scopeConversation(null, null);
		scopeConversation('other', 'valdoria');
		finish();
		await answering;
		expect(kept).toEqual([]);
		scopeConversation(null, null);
	});
});
