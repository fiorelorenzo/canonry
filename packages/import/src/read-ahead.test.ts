/**
 * LOR-1998: documents are read several at a time and delivered one at a time in the job's order,
 * whatever order their readings end in, and a cancel tells every call made before it stops.
 */
import { APICallError, type LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import type { ImportJob, JobEvent } from './driver.js';
import { GatewayDriver } from './gateway-driver.js';
import { readAhead } from './read-ahead.js';
import { InMemoryImageStore } from './images.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { InMemorySourceReader } from './sources.js';

type Options = Parameters<MockLanguageModelV4['doGenerate']>[0];

const finishes = {
	content: [
		{
			type: 'tool-call' as const,
			toolCallId: 'f',
			toolName: 'job_finish',
			input: JSON.stringify({ outcome: 'completed', summary: '' })
		}
	],
	finishReason: { unified: 'tool-calls' as const, raw: undefined },
	usage: {
		inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 5, text: 5, reasoning: undefined }
	},
	warnings: []
};

/** A model whose every call waits until the test answers or refuses it, by document. */
function heldModel() {
	const asked: string[] = [];
	const open = new Map<string, { answer: () => void; refuse: (error: unknown) => void }>();
	const model = new MockLanguageModelV4({
		doGenerate: (options: Options) => {
			const id = /document with id \\?"([^"\\]+)/.exec(JSON.stringify(options.prompt))![1]!;
			asked.push(id);
			return new Promise((resolve, reject) => {
				open.set(id, {
					answer: () => {
						open.delete(id);
						resolve(finishes);
					},
					refuse: (error) => {
						open.delete(id);
						reject(error);
					}
				});
				options.abortSignal?.addEventListener('abort', () => reject(options.abortSignal!.reason));
			});
		}
	});
	return { model, asked, open };
}

const spentOnACall = {
	purpose: 'import',
	provider: 'test',
	modelId: 'test',
	inputTokens: 10,
	outputTokens: 5,
	credits: 1,
	costEur: 0.01,
	ownKey: false,
	latencyMs: 1
};

const progress = (documentId: string, status: 'running' | 'cancelled' | 'finished'): JobEvent => ({
	type: 'progress',
	jobId: 'j',
	documentId,
	step: 1,
	status,
	entityCount: 0,
	relationCount: 0,
	detail: ''
});
const finished = (documentId: string) => progress(documentId, 'finished');

async function until(condition: () => boolean): Promise<void> {
	await expect.poll(condition, { timeout: 5000 }).toBe(true);
}

async function run(
	model: LanguageModel,
	documents: number,
	options: { maxCredits?: number; parallel?: number; pricePerOutputMTok?: number } = {}
) {
	const ids = Array.from({ length: documents }, (_, i) => `doc-${i + 1}`);
	const driver = new GatewayDriver({
		gateway: (wrapped) => wrapped,
		models: {
			resolve: async () => ({
				languageModel: model,
				provider: 'test',
				modelId: 'test',
				params: {
					pricePerInputMTok: 1,
					pricePerOutputMTok: options.pricePerOutputMTok ?? 2,
					creditsPerEur: 100
				}
			})
		},
		rateLimitWaits: [5, 5],
		...(options.parallel ? { parallel: options.parallel } : {})
	});
	const job: ImportJob = {
		id: 'job-1998',
		playbook: await loadBuiltinPlaybook('generic'),
		documents: ids.map((id) => ({ id, sourcePath: `${id}.md` })),
		budget: { maxCredits: options.maxCredits ?? 1000 },
		sources: new InMemorySourceReader({
			files: Object.fromEntries(ids.map((id) => [`${id}.md`, 'A note.']))
		}),
		images: new InMemoryImageStore()
	};
	const events: JobEvent[] = [];
	const done = (async () => {
		for await (const event of driver.startJob(job)) events.push(event);
	})();
	return { driver, events, done };
}

const told = (events: JobEvent[]) =>
	events.map((e) => `${e.documentId} ${e.type === 'progress' ? e.status : e.type}`);

describe('reading several documents at once (LOR-1998)', () => {
	it('reads four at a time and delivers them in order, a call told as soon as it returns', async () => {
		const { model, asked, open } = heldModel();
		const { events, done } = await run(model, 6);

		await until(() => open.has('doc-1'));
		open.get('doc-1')!.answer();
		await until(() => open.size === 4);
		expect(asked).toEqual(['doc-1', 'doc-2', 'doc-3', 'doc-4', 'doc-5']);

		open.get('doc-4')!.answer();
		await until(() => open.has('doc-6'));
		open.get('doc-3')!.answer();
		await until(() => events.length === 4);
		// Both were read before the second: their cost is told, what they found waits.
		expect(told(events).slice(2)).toEqual(['doc-4 usage', 'doc-3 usage']);

		for (const id of ['doc-6', 'doc-5', 'doc-2']) open.get(id)!.answer();
		await done;
		expect(told(events).filter((line) => !line.endsWith('usage'))).toEqual(
			[1, 2, 3, 4, 5, 6].map((n) => `doc-${n} finished`)
		);
	});

	it('reads no further than eight documents past one that is slow', async () => {
		const { model, asked, open } = heldModel();
		const { done } = await run(model, 12);

		await until(() => open.has('doc-1'));
		open.get('doc-1')!.answer();
		for (let answered = 3; answered <= 9; answered++) {
			await until(() => open.has(`doc-${answered}`));
			open.get(`doc-${answered}`)!.answer();
		}
		await until(() => open.size === 1);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(asked).toHaveLength(9);

		open.get('doc-2')!.answer();
		for (let answered = 10; answered <= 12; answered++) {
			await until(() => open.has(`doc-${answered}`));
			open.get(`doc-${answered}`)!.answer();
		}
		await done;
	});

	it.each([
		[1, ['doc-1', 'doc-2']],
		[4, ['doc-1', 'doc-2', 'doc-3']]
	])(
		'reads nothing past a first page still being written, then up to its bound of %i',
		async (parallel, afterSecond) => {
			const started: string[] = [];
			const stream = readAhead(
				['doc-1', 'doc-2', 'doc-3'].map((id) => ({ id, sourcePath: `${id}.md` })),
				async function* ({ id }) {
					started.push(id);
					yield { type: 'usage', jobId: 'j', documentId: id, step: 1, ...spentOnACall };
					yield finished(id);
				},
				{
					parallel,
					signal: new AbortController().signal,
					abort: () => {},
					mayStart: () => true
				}
			);
			const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

			// A document is its call and then its end, and the end is what the consumer writes on.
			const take = async () => {
				await stream.next();
				await tick();
				await stream.next();
				await tick();
			};
			await take();
			expect(started).toEqual(['doc-1']);
			await take();
			expect(started).toEqual(afterSecond);
			await stream.return(undefined);
		}
	);

	it('cancels every call out, tells the calls made before anything else and starts no more', async () => {
		const { model, asked, open } = heldModel();
		const { driver, events, done } = await run(model, 7);

		await until(() => open.has('doc-1'));
		open.get('doc-1')!.answer();
		await until(() => open.size === 4);
		open.get('doc-4')!.answer();
		await until(() => open.has('doc-6'));
		driver.cancel('job-1998');
		await done;

		expect(asked).toHaveLength(6);
		// The one that was read is told first: its cost is recorded before a caller that
		// refuses a cancelled job's documents gets to refuse one.
		expect(told(events).slice(2)).toEqual([
			'doc-4 usage',
			'doc-2 cancelled',
			'doc-3 cancelled',
			'doc-4 finished',
			'doc-5 cancelled',
			'doc-6 cancelled'
		]);
	});

	it('cancels under a consumer that is writing: the calls made come first, and nothing starts', async () => {
		const controller = new AbortController();
		const started: string[] = [];
		let finishThird = (): void => {};
		const stream = readAhead(
			['doc-1', 'doc-2', 'doc-3', 'doc-4'].map((id) => ({ id, sourcePath: `${id}.md` })),
			async function* ({ id }) {
				started.push(id);
				if (id === 'doc-1') yield finished(id);
				else if (id === 'doc-2') {
					yield progress(id, 'running');
					await new Promise((resolve) => controller.signal.addEventListener('abort', resolve));
					yield progress(id, 'cancelled');
				} else {
					await new Promise<void>((resolve) => (finishThird = resolve));
					yield { type: 'usage', jobId: 'j', documentId: id, step: 1, ...spentOnACall };
				}
			},
			{
				parallel: 2,
				signal: controller.signal,
				abort: () => controller.abort(),
				mayStart: () => true
			}
		);

		await stream.next();
		const second = await stream.next();
		// The consumer is busy: the third call returns and the job is cancelled meanwhile.
		finishThird();
		await new Promise((resolve) => setTimeout(resolve, 10));
		controller.abort();
		await new Promise((resolve) => setTimeout(resolve, 10));
		const rest: JobEvent[] = [];
		for await (const next of stream) rest.push(next);

		expect(second.value).toMatchObject({ documentId: 'doc-2', status: 'running' });
		expect(told(rest)).toEqual(['doc-3 usage', 'doc-2 cancelled']);
		expect(started).toEqual(['doc-1', 'doc-2', 'doc-3']);
	});

	it('aborts what is being read when its consumer stops', async () => {
		const controller = new AbortController();
		const stream = readAhead(
			['doc-1', 'doc-2', 'doc-3'].map((id) => ({ id, sourcePath: `${id}.md` })),
			async function* ({ id }) {
				if (id === 'doc-3') {
					await new Promise((resolve) => controller.signal.addEventListener('abort', resolve));
				}
				yield finished(id);
			},
			{
				parallel: 4,
				signal: controller.signal,
				abort: () => controller.abort(),
				mayStart: () => true
			}
		);

		await stream.next();
		await stream.next();
		await stream.return(undefined);
		expect(controller.signal.aborted).toBe(true);
	});

	it('waits for a call to return rather than stop a document the budget can still pay', async () => {
		const { model, asked, open } = heldModel();
		// One call's worst case is nearly the whole budget, what a call really costs is nothing.
		const { events, done } = await run(model, 3, {
			maxCredits: 30,
			pricePerOutputMTok: 10
		});
		for (const id of ['doc-1', 'doc-2', 'doc-3']) {
			await until(() => open.has(id));
			expect(open.size).toBe(1);
			open.get(id)!.answer();
		}
		await done;
		expect(asked).toEqual(['doc-1', 'doc-2', 'doc-3']);
		expect(told(events).filter((line) => line.endsWith('finished'))).toHaveLength(3);
	});

	it('waits out a provider that refuses calls for coming too fast, then sends fewer', async () => {
		const tooFast = () =>
			new APICallError({
				message: 'slow down',
				url: 'u',
				requestBodyValues: {},
				statusCode: 429,
				isRetryable: false
			});
		const { model, asked, open } = heldModel();
		const { events, done } = await run(model, 4);

		await until(() => open.has('doc-1'));
		open.get('doc-1')!.answer();
		await until(() => open.size === 3);
		for (const id of ['doc-2', 'doc-3', 'doc-4']) open.get(id)!.refuse(tooFast());
		for (let answered = 0; answered < 3; answered++) {
			await until(() => open.size > 0);
			await new Promise((resolve) => setTimeout(resolve, 20));
			if (answered === 0) expect(open.size).toBe(1);
			const [next] = open.values();
			next!.answer();
		}
		await done;
		expect(asked).toHaveLength(7);
		expect(told(events).filter((line) => line.endsWith('finished'))).toHaveLength(4);
	});

	it('fails the document only when the refusals outlast the waits', async () => {
		const model = new MockLanguageModelV4({
			doGenerate: async () => {
				throw new APICallError({
					message: 'slow down',
					url: 'u',
					requestBodyValues: {},
					statusCode: 429,
					isRetryable: false
				});
			}
		});
		const { events, done } = await run(model, 1);
		await done;
		expect(model.doGenerateCalls).toHaveLength(3);
		expect(told(events)).toEqual(['doc-1 failed']);
	});
});
