/**
 * LOR-1998: an import's documents are read several at a time and delivered one at a time, in
 * the job's order. Reading a document is waiting for a model and learns nothing from the
 * documents before it, so it can overlap; what the consumer writes (matching, cards,
 * checkpoints, the charge) depends on order, so it is handed one document at a time.
 */
import type { JobDocument, JobEvent } from './driver.js';

/** How many documents may be read and not yet delivered, per document read at once. A slow
 * document at the head holds the others back past it, and what a cancel throws away grows
 * with it. */
const AHEAD = 2;

/** Nothing is read ahead until the first document is delivered, so a run stopped before its
 * consumer has written anything has made the calls of one document. Nor ever one at a time:
 * the next document waits for the consumer to be done with this one. */

interface Reading {
	events: JobEvent[];
	done: boolean;
	failed?: { error: unknown };
}

/** Events of one document are contiguous and in document order, except `usage`: a call that
 * was made is delivered as soon as it returns, so its cost is recorded whatever happens to
 * the document it was for. Once `signal` aborts, no document is started, the ones being read
 * are waited for and every `usage` comes before anything else. */
export async function* readAhead(
	documents: readonly JobDocument[],
	read: (document: JobDocument) => AsyncIterable<JobEvent>,
	options: {
		parallel: number;
		signal: AbortSignal;
		abort: () => void;
		/** False once no further document may be read: the job's budget is spent. */
		mayStart: () => boolean;
	}
): AsyncGenerator<JobEvent> {
	const readings: Reading[] = [];
	const spent: JobEvent[] = [];
	const tasks: Promise<void>[] = [];
	let running = 0;
	let wake = (): void => {};
	const start = (document: JobDocument): void => {
		const reading: Reading = { events: [], done: false };
		readings.push(reading);
		running++;
		tasks.push(
			(async () => {
				try {
					for await (const event of read(document)) {
						(event.type === 'usage' ? spent : reading.events).push(event);
						wake();
					}
				} catch (error) {
					reading.failed = { error };
				} finally {
					running--;
					reading.done = true;
					wake();
				}
			})()
		);
	};
	const stop = async (): Promise<void> => {
		if (running > 0) options.abort();
		await Promise.all(tasks);
	};

	let next = 0;
	try {
		for (;;) {
			const window = next === 0 || options.parallel === 1 ? 1 : options.parallel * AHEAD;
			while (
				readings.length < documents.length &&
				running < options.parallel &&
				readings.length - next < window &&
				!options.signal.aborted &&
				options.mayStart()
			) {
				start(documents[readings.length]!);
			}
			const reading = readings[next];
			if (options.signal.aborted || reading?.failed) break;
			const event = spent.shift() ?? reading?.events.shift();
			if (event) {
				yield event;
			} else if (!reading) {
				return;
			} else if (reading.done) {
				next++;
			} else {
				await new Promise<void>((resolve) => (wake = resolve));
			}
		}
		await stop();
		yield* spent.splice(0);
		for (const reading of readings.slice(next)) {
			if (reading.failed) throw reading.failed.error;
			yield* reading.events;
		}
	} finally {
		await stop();
	}
}
