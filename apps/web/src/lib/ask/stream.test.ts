/**
 * The client half of Ask: the SSE framing, which is worth a test because an event can straddle
 * a chunk boundary and a reader that splits per chunk instead of per blank line loses it, and
 * the request body.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	AskNotSent,
	consumeAskStream,
	streamAsk,
	type AskDone,
	type AskSource
} from '#lib/ask/stream.ts';

const parsers = vi.hoisted(() => ({ order: [] as string[], missing: false }));
vi.mock('./events.ts', async (original) => {
	const real = await original<typeof import('./events.ts')>();
	return {
		...real,
		get dispatch() {
			parsers.order.push('parsers');
			if (parsers.missing) throw new TypeError('Failed to fetch dynamically imported module');
			return real.dispatch;
		}
	};
});

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	return new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
			controller.close();
		}
	});
}

const ownCanon: AskSource = {
	kind: 'own_canon',
	entityId: '11111111-1111-4111-8111-111111111111',
	entityName: 'Aldric Vane',
	entitySlug: 'aldric-vane',
	statement: 'He now answers to the Ashen Ledger.'
};

describe('consumeAskStream', () => {
	it('reassembles an event split across two chunks', async () => {
		const tokens: string[] = [];
		await consumeAskStream(
			streamOf(['event: token\ndata: {"delta":"Answers to ', 'the Ashen Ledger"}\n\n']),
			{ onToken: (delta) => tokens.push(delta) }
		);
		expect(tokens).toEqual(['Answers to the Ashen Ledger']);
	});

	it('delivers sources before tokens, in arrival order, and the done payload last', async () => {
		const seen: string[] = [];
		let sources: AskSource[] = [];
		let done: AskDone | null = null;
		await consumeAskStream(
			streamOf([
				`event: sources\ndata: ${JSON.stringify({ sources: [ownCanon], followUps: ['Who owes him?'] })}\n\n`,
				'event: token\ndata: {"delta":"a"}\n\nevent: token\ndata: {"delta":"b"}\n\n',
				'event: done\ndata: {"generated":true,"answer":"ab","credits":1}\n\n'
			]),
			{
				onSources: (list) => {
					seen.push('sources');
					sources = list;
				},
				onToken: () => seen.push('token'),
				onDone: (payload) => {
					seen.push('done');
					done = payload;
				}
			}
		);
		expect(seen).toEqual(['sources', 'token', 'token', 'done']);
		expect(sources).toEqual([ownCanon]);
		// issue #678: a `done` frame with no `loss` field is a turn that finished, and it
		// parses as one rather than being dropped.
		expect(done).toEqual({ answer: 'ab', generated: true, loss: null });
	});

	it('issue #678: carries the truncation report off the done event, and drops a malformed one rather than claiming a loss', async () => {
		let done: AskDone | null = null;
		await consumeAskStream(
			streamOf([
				`event: done\ndata: ${JSON.stringify({
					generated: true,
					answer: 'The Harbourmaster keeps',
					credits: 1,
					loss: { truncated: true, lostProposals: 1 }
				})}\n\n`
			]),
			{ onDone: (payload) => (done = payload) }
		);
		expect(done).toEqual({
			answer: 'The Harbourmaster keeps',
			generated: true,
			loss: { truncated: true, lostProposals: 1 }
		});

		// A `loss` this schema cannot read must not reach a surface as a partial claim: the
		// panel would then say a proposal was lost on the strength of a field it could not
		// parse. The whole frame is dropped, exactly as every other malformed event is.
		let second: AskDone | null = null;
		await consumeAskStream(
			streamOf(['event: done\ndata: {"generated":true,"loss":{"truncated":"yes"}}\n\n']),
			{ onDone: (payload) => (second = payload) }
		);
		expect(second).toBeNull();
	});

	it('reads a final event that arrived without its trailing blank line', async () => {
		let message: string | null = null;
		await consumeAskStream(streamOf(['event: error\ndata: {"message":"Ask failed."}']), {
			onError: (value) => (message = value)
		});
		expect(message).toBe('Ask failed.');
	});

	it('drops an event whose payload does not match its shape rather than passing it on', async () => {
		let called = false;
		await consumeAskStream(
			streamOf([
				'event: token\ndata: {"text":"wrong field"}\n\n',
				'event: sources\ndata: not json\n\n'
			]),
			{ onToken: () => (called = true), onSources: () => (called = true) }
		);
		expect(called).toBe(false);
	});
});

describe('streamAsk (issue #380, decision R5)', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('forwards history and context in the request body, unchanged, alongside question and detailLevel', async () => {
		let requestBody: unknown;
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init: RequestInit) => {
				requestBody = JSON.parse(init.body as string);
				return new Response(new ReadableStream({ start: (c) => c.close() }), { status: 200 });
			})
		);

		const history = [
			{ role: 'gm' as const, text: 'What happened to the old commander?' },
			{ role: 'loremaster' as const, text: 'He was dismissed after the Sable Winter.' }
		];
		const context = { kind: 'entry' as const, name: 'Aldric Vane', entityType: 'character' };

		await streamAsk(
			{
				universeSlug: 'valdoria-reach',
				question: 'Who commands the watch now?',
				detailLevel: 'normal',
				history,
				context
			},
			{}
		);

		expect(requestBody).toEqual({
			question: 'Who commands the watch now?',
			detailLevel: 'normal',
			history,
			context
		});
	});
});

describe('the parsers of the answer', () => {
	afterEach(() => {
		parsers.missing = false;
		vi.unstubAllGlobals();
	});

	const question = { universeSlug: 'w', question: 'Who?', detailLevel: 'normal' as const };

	it('are there before the question is sent, which is what costs', async () => {
		parsers.order = [];
		vi.stubGlobal('fetch', async () => {
			parsers.order.push('post');
			return new Response(streamOf([]));
		});
		await streamAsk(question, {});
		expect(parsers.order.slice(0, 2)).toEqual(['parsers', 'post']);
	});

	it('when they cannot be had, nothing is sent', async () => {
		parsers.missing = true;
		const sent = vi.fn();
		vi.stubGlobal('fetch', sent);
		await expect(streamAsk(question, {})).rejects.toBeInstanceOf(AskNotSent);
		expect(sent).not.toHaveBeenCalled();
	});
});
