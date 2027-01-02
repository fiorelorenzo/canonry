import { afterEach, describe, expect, it, vi } from 'vitest';
import { ask } from './conversation.ts';
import { quickAskState, scopeConversation, startConversation } from './quick-ask-state.svelte.ts';

vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/w/valdoria'), data: { user: { id: 'gm' } } }
}));
vi.mock('#lib/components/credits/refresh.ts', () => ({ refreshCredits: vi.fn() }));
vi.mock('#lib/components/loremaster/signals.svelte.ts', () => ({
	refreshLoremaster: vi.fn()
}));

const asker = {
	universeSlug: 'valdoria',
	context: null,
	failedMessage: '',
	keepFailedMessage: 'Not kept.'
};

/** An answer that arrives only when told to, saying what the server kept, and every request. */
function server(exchangeId: string | null = 'k1') {
	const requests: { url: string; body: { conversationId: string } }[] = [];
	let finish: () => void = () => {};
	vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
		const body = JSON.parse(init.body) as { conversationId: string };
		requests.push({ url, body });
		return new Response(
			new ReadableStream<Uint8Array>({
				start(controller) {
					finish = () => {
						const done = { generated: true, conversationId: body.conversationId, exchangeId };
						const events =
							'event: token\ndata: {"delta":"The captain."}\n\n' +
							`event: done\ndata: ${JSON.stringify(done)}\n\n`;
						controller.enqueue(new TextEncoder().encode(events));
						controller.close();
					};
				}
			})
		);
	});
	return { requests, finish: () => finish() };
}

describe('asking, when the server keeps the answer (LOR-1985)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('sends one request per question, and a follow-up under the same conversation', async () => {
		const { requests, finish } = server();
		startConversation();
		const asked = quickAskState.conversationId;
		for (const question of ['Who was Aldric?', 'And after?']) {
			const sent = requests.length;
			const answering = ask(question, asker);
			await vi.waitFor(() => expect(requests).toHaveLength(sent + 1));
			finish();
			await answering;
		}
		expect(requests.map((request) => [request.url, request.body.conversationId])).toEqual([
			['/w/valdoria/ask', asked],
			['/w/valdoria/ask', asked]
		]);
		expect(quickAskState.turns.map((turn) => turn.keepError)).toEqual([null, null]);
	});

	it('leaves a conversation started meanwhile alone when the answer ends', async () => {
		const { requests, finish } = server();
		startConversation();
		const answering = ask('Who was Aldric?', asker);
		startConversation();
		const next = quickAskState.conversationId;
		await vi.waitFor(() => expect(requests).toHaveLength(1));
		finish();
		await answering;
		expect(quickAskState.conversationId).toBe(next);
		expect(quickAskState.turns).toEqual([]);
	});

	it('says so under an answer the server could not keep', async () => {
		const { requests, finish } = server(null);
		startConversation();
		const answering = ask('Who was Aldric?', asker);
		await vi.waitFor(() => expect(requests).toHaveLength(1));
		finish();
		await answering;
		expect(quickAskState.turns[0]!.keepError).toBe('Not kept.');
	});
});

describe('a question refused for credits', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('stays in the box, and comes back after the page was left for the plans', async () => {
		vi.stubGlobal(
			'fetch',
			async () =>
				new Response('event: error\ndata: {"message":"No credits.","reason":"credits"}\n\n')
		);
		const kept = new Map<string, string>();
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => kept.set(key, value),
			removeItem: (key: string) => kept.delete(key)
		});
		startConversation();
		scopeConversation('gm', 'valdoria');
		await ask('Who keeps the pier?', asker);
		expect(quickAskState.draft).toBe('Who keeps the pier?');

		// A fresh load: nothing in memory, the account and no world yet.
		scopeConversation(null, null);
		quickAskState.draft = '';
		scopeConversation('gm', 'valdoria');
		expect(quickAskState.draft).toBe('Who keeps the pier?');
	});
});
