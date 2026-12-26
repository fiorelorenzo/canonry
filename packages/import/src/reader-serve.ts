/**
 * The reading half of `reader-process.ts`: what runs in the process started for one upload. It
 * holds the one `ArchiveSourceReader` of that upload and answers for it.
 *
 * A thread of its own watches it, because the main one may be inside a parse that never
 * returns: past its memory limit, or once the process that started it is gone, it is killed.
 */
import { writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { ArchiveSourceReader } from './archive.js';
import { reportSteps } from './budget.js';
import { documentsForPlaybook } from './documents.js';
import type { OpenedUpload, ReaderReply, ReaderRequest } from './reader-protocol.js';

/** Resident memory covers what a heap limit does not: buffers, wasm memory and native code. */
const WATCHDOG = `
const { workerData } = require('node:worker_threads');
setInterval(() => {
	if (process.ppid !== workerData.parent || process.memoryUsage.rss() > workerData.memoryBytes) {
		process.kill(process.pid, 'SIGKILL');
	}
}, 50);
`;

const openArchive = (bytes: Uint8Array, fileName: string) =>
	ArchiveSourceReader.openUpload(bytes, fileName);

/** `open` is replaced only by the tests, with a parser that misbehaves. */
export function serveReader(open: typeof openArchive = openArchive): void {
	const send = (reply: ReaderReply) => process.send!(reply);
	new Worker(WATCHDOG, {
		eval: true,
		workerData: { parent: process.ppid, memoryBytes: Number(process.argv[2]) }
	}).unref();
	// Where the whole machine runs out, this is the process to end rather than the server.
	try {
		writeFileSync('/proc/self/oom_score_adj', '1000');
	} catch {
		// Not Linux.
	}

	let reader: ArchiveSourceReader;
	async function answer(request: ReaderRequest): Promise<unknown> {
		switch (request.op) {
			case 'open': {
				reader = open(request.bytes, request.fileName);
				await reader.prepare();
				const opened: OpenedUpload = {
					kanka: reader.kanka()?.documents() ?? null,
					sourceIds: [...reader.sourceIds()],
					oneNoteEnvelopes: reader.oneNoteEnvelopes,
					oneStoreNotebooks: reader.oneStoreNotebooks
				};
				return opened;
			}
			case 'renderPage':
				return reader.renderPage(request.path, request.page);
			case 'documentsFor':
				return documentsForPlaybook(request.playbookId, reader);
			default:
				return reader[request.op](request.path);
		}
	}

	reportSteps(() => send({ step: true }));
	process.on('disconnect', () => process.exit(0));
	process.on('message', (request: ReaderRequest) => {
		answer(request).then(
			(value) => send({ ok: true, value }),
			(error: unknown) => {
				const { name, message, stack } = error instanceof Error ? error : new Error(String(error));
				send({ ok: false, error: { name, message, stack } });
			}
		);
	});
	send({ ready: true });
}
