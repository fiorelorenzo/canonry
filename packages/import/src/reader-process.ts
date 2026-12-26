/**
 * An upload read in a process of its own (LOR-1983). The bounds in `ArchiveSourceReader` say
 * what a file may cost; this is what holds when a parser meets an input nobody thought of, so
 * that the server answers everybody else meanwhile.
 *
 * A process rather than a worker thread: a worker's `resourceLimits` bound its JavaScript heap
 * alone, not buffers, wasm memory or what native code allocates, and `terminate()` cannot stop
 * native code. A process is measured by all the memory it holds and `SIGKILL` always ends it.
 *
 * One process per upload or job, sent one request at a time. It is killed past its memory
 * limit, and when a request goes `deadlineMs` without a file got through; the caller then gets
 * `UploadTooHeavyError`. A kill while reading one entry refuses that entry alone, and the next
 * request starts a new process.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	ArchiveEntryExtractionError,
	ArchiveParseError,
	ArchiveTooLargeError,
	KankaTooLargeError,
	PathTraversalError,
	TooManyEntriesError,
	UnsupportedCompressionError,
	ZipBombError
} from './archive.js';
import { DocxTooLargeError } from './docx.js';
import type { JobDocument } from './driver.js';
import { ImageDimensionsTooLargeError, ImageTooLargeError } from './images.js';
import { kankaIndex, type KankaIndex } from './kanka.js';
import {
	MhtmlLocationError,
	MhtmlParseError,
	MhtmlPartTooLargeError,
	MhtmlTooManyPartsError
} from './mhtml.js';
import { OneStoreParseError, OneStoreTooLargeError } from './onestore.js';
import { PdfPageNotFoundError, PdfParseError } from './pdf.js';
import type { OpenedUpload, ReaderReply, ReaderRequest } from './reader-protocol.js';
import {
	SourceNotFoundError,
	type BinaryAsset,
	type RenderedPage,
	type SourceEntry,
	type SourceReader,
	type SourceReadResult
} from './sources.js';
import type { UploadSniff } from './upload-format.js';

/** The reading's process failed, as opposed to a file it read and refused: nothing is known of
 * what that file says, so no caller may take it for empty (`job-runner.ts`). */
export class UploadReaderError extends Error {}

export class UploadTooHeavyError extends UploadReaderError {
	constructor(why = 'it takes too long or too much memory to read') {
		super(`the upload cannot be read: ${why}`);
		this.name = 'UploadTooHeavyError';
	}
}

export class UploadReaderCrashedError extends UploadReaderError {
	constructor(why: string) {
		super(`the upload reader ${why}`);
		this.name = 'UploadReaderCrashedError';
	}
}

/** No process could be started to read with, which says nothing of the upload. */
export class UploadReaderStartError extends UploadReaderError {
	constructor(why: string) {
		super(`the upload reader did not start: ${why}`);
		this.name = 'UploadReaderStartError';
	}
}

/** Every reader was taken for longer than the asker would wait. */
export class UploadReaderBusyError extends UploadReaderError {
	constructor() {
		super('every upload reader is taken');
		this.name = 'UploadReaderBusyError';
	}
}

export class UploadReaderClosedError extends UploadReaderError {
	constructor() {
		super('the upload reader was closed');
		this.name = 'UploadReaderClosedError';
	}
}

/** The errors a reading throws, made again on this side so that `instanceof` still tells
 * them apart. Anything else arrives as a plain `Error` with its name and stack. */
const READING_ERRORS: Record<string, { prototype: Error }> = {
	ArchiveEntryExtractionError,
	ArchiveParseError,
	ArchiveTooLargeError,
	DocxTooLargeError,
	ImageDimensionsTooLargeError,
	ImageTooLargeError,
	KankaTooLargeError,
	MhtmlLocationError,
	MhtmlParseError,
	MhtmlPartTooLargeError,
	MhtmlTooManyPartsError,
	OneStoreParseError,
	OneStoreTooLargeError,
	PathTraversalError,
	PdfPageNotFoundError,
	PdfParseError,
	SourceNotFoundError,
	TooManyEntriesError,
	UnsupportedCompressionError,
	ZipBombError
};

/** How long one file of an upload may take. The slowest a bound lets through, a notebook
 * cabinet, takes some 20 s. */
const DEADLINE_MS = 60_000;
/** Resident memory of one reader. The largest corpus measured peaks at about 400 MB. */
const MEMORY_BYTES = 1024 ** 3;
/** Readers at a time, running imports included, so that together they stay near 3 GiB. */
const READERS = 3;
/** How long a request waits for a reader before it is told the server is busy. */
const WAIT_MS = 30_000;

const SOURCE_ENTRY = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'reader-child.dev.mjs'
);

/** The processes alive, ended with this one. One in a parse cannot see that its parent has
 * gone, so its own watchdog is what covers a parent that was killed. */
const running = new Set<ChildProcess>();
let endingWithUs = false;

function startProcess(entry: string, memoryBytes: number): ChildProcess {
	const { NODE_ENV, LANG, LC_ALL, TZ } = process.env;
	const child = spawn(
		process.execPath,
		[`--max-old-space-size=${Math.ceil(memoryBytes / 1024 ** 2)}`, entry, String(memoryBytes)],
		{
			stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
			serialization: 'advanced',
			// A parser has no use for the server's credentials, so they are not handed to it.
			// This is not containment: the process runs as the server's user, with its files and
			// its network.
			env: { NODE_ENV, LANG, LC_ALL, TZ }
		}
	);
	if (!endingWithUs) {
		endingWithUs = true;
		process.once('exit', () => {
			for (const left of running) left.kill('SIGKILL');
		});
	}
	running.add(child);
	return child;
}

interface Waiting {
	resolve(value: unknown): void;
	reject(error: Error): void;
}

/** One process, and the request it is answering. */
class ReaderChild {
	exited = false;
	private readonly child: ChildProcess;
	private ready = false;
	/** The first request, held until the process listens for it. */
	private unsent: ReaderRequest | undefined;
	private killedFor: Error | undefined;
	private timer: NodeJS.Timeout | undefined;
	private waiting: Waiting | undefined;
	private readonly deadlineMs: number;

	constructor(entry: string, memoryBytes: number, deadlineMs: number) {
		this.deadlineMs = deadlineMs;
		this.child = startProcess(entry, memoryBytes);
		this.child.on('message', (reply: ReaderReply) => this.receive(reply));
		this.child.on('error', (error) =>
			this.ended(
				this.killedFor ??
					(this.ready
						? new UploadReaderCrashedError(`failed: ${error.message}`)
						: new UploadReaderStartError(error.message))
			)
		);
		this.child.on('exit', (code, signal) => {
			// Killed by the watchdog or the kernel, or aborted by V8 out of heap.
			const why = !this.ready
				? new UploadReaderStartError(`it ended with ${signal ?? code}`)
				: signal !== null || code === 134
					? new UploadTooHeavyError()
					: new UploadReaderCrashedError(`stopped with code ${code}`);
			this.ended(this.killedFor ?? why);
		});
		// The server is not kept running for a reader that nothing is waiting on.
		this.child.unref();
		this.child.channel?.unref();
	}

	request(request: ReaderRequest): Promise<unknown> {
		return new Promise((resolve, reject) => {
			this.waiting = { resolve, reject };
			this.timer = setTimeout(
				() => this.kill(new UploadTooHeavyError('one file took past the deadline')),
				this.deadlineMs
			);
			if (this.ready) this.send(request);
			else this.unsent = request;
		});
	}

	private send(request: ReaderRequest): void {
		this.child.send(request, (error) => {
			if (error) this.kill(new UploadReaderCrashedError(`could not be asked: ${error.message}`));
		});
	}

	kill(why: Error): void {
		this.killedFor ??= why;
		this.child.kill('SIGKILL');
	}

	private receive(reply: ReaderReply): void {
		// Nothing more is taken from a process being killed.
		if (this.killedFor) return;
		// Whatever the other process sends that is no reply ends it, not the server.
		if (typeof reply !== 'object' || reply === null) return this.garbled();
		if ('ready' in reply || 'step' in reply) {
			this.ready = true;
			this.timer?.refresh();
			if (this.unsent) this.send(this.unsent);
			this.unsent = undefined;
			return;
		}
		if (reply.ok !== true && typeof reply.error?.name !== 'string') return this.garbled();
		clearTimeout(this.timer);
		const waiting = this.waiting;
		this.waiting = undefined;
		if (reply.ok) return waiting?.resolve(reply.value);
		const { name, message, stack } = reply.error;
		const known = Object.hasOwn(READING_ERRORS, name) ? READING_ERRORS[name] : undefined;
		const error = Object.assign(Object.create(known?.prototype ?? Error.prototype) as Error, {
			name,
			message,
			stack
		});
		waiting?.reject(error);
	}

	private garbled(): void {
		this.kill(new UploadReaderCrashedError('sent what is not a reply'));
	}

	private ended(why: Error): void {
		if (this.exited) return;
		this.exited = true;
		running.delete(this.child);
		clearTimeout(this.timer);
		if (!(why instanceof UploadReaderClosedError)) console.warn(why.message);
		this.waiting?.reject(why);
		this.waiting = undefined;
	}
}

/** So many readers at a time, and one per owner; the rest wait their turn. */
class Lane {
	private readonly holders = new Set<{ owner: string | undefined }>();
	private readonly queue: { owner: string | undefined; grant: (release: () => void) => void }[] =
		[];
	private readonly size: number;

	constructor(size: number) {
		this.size = size;
	}

	/** A place, once there is one: within `waitMs`, where 0 takes only a free one. */
	take(
		owner: string | undefined,
		signal: AbortSignal | undefined,
		waitMs: number
	): Promise<() => void> {
		return new Promise((resolve, reject) => {
			if (signal?.aborted) return reject(new UploadReaderClosedError());
			let timer: NodeJS.Timeout | undefined;
			const settle = () => {
				clearTimeout(timer);
				signal?.removeEventListener('abort', abandon);
			};
			const waiter = {
				owner,
				grant: (release: () => void) => {
					settle();
					resolve(release);
				}
			};
			const leave = (why: Error) => {
				const at = this.queue.indexOf(waiter);
				if (at !== -1) this.queue.splice(at, 1);
				settle();
				reject(why);
			};
			const abandon = () => leave(new UploadReaderClosedError());
			signal?.addEventListener('abort', abandon, { once: true });
			this.queue.push(waiter);
			this.next();
			if (!this.queue.includes(waiter)) return;
			if (waitMs === 0) leave(new UploadReaderBusyError());
			else if (waitMs !== Infinity) {
				timer = setTimeout(() => leave(new UploadReaderBusyError()), waitMs);
			}
		});
	}

	private next(): void {
		for (let at = 0; at < this.queue.length && this.holders.size < this.size;) {
			const { owner, grant } = this.queue[at]!;
			if (owner !== undefined && [...this.holders].some((holder) => holder.owner === owner)) {
				at += 1;
				continue;
			}
			this.queue.splice(at, 1);
			const holder = { owner };
			this.holders.add(holder);
			grant(() => {
				if (this.holders.delete(holder)) this.next();
			});
		}
	}
}

/** Every reader of the server. A request closes its reader before it answers; a running import
 * keeps its own to the end, and the queue starts two at most, which leaves one for requests. */
const readers = new Lane(READERS);

export interface UploadReaderOptions {
	/** The account reading: it holds one reader at a time for its requests, and one for its
	 * running import. */
	owner?: string;
	/** The reader of a running import. */
	job?: boolean;
	/** How long to wait for a reader, 0 for none unless one is free. A request waits 30 s by
	 * default, a running import as long as it takes. */
	waitMs?: number;
	/** Aborting closes the reader, a request under way included. */
	signal?: AbortSignal | undefined;
	deadlineMs?: number;
	memoryBytes?: number;
	/** The script of the process. A build names its own in `UPLOAD_READER_ENTRY`. */
	entry?: string;
}

/** The `SourceReader` of an upload whose files are read in another process. Close it. */
export class UploadReader implements SourceReader {
	oneNoteEnvelopes = 0;
	oneStoreNotebooks = 0;
	private index: KankaIndex | null = null;
	private child: ReaderChild | undefined;
	/** Set once the upload has been opened. */
	private opened = false;
	private closed = false;
	/** Set once the process has ended over the upload as a whole: nothing of it can be read. */
	private broken: unknown;
	/** The first failure of the reading's process not yet taken (`takeFailure`). */
	private failure: UploadReaderError | undefined;
	/** The entries whose reading ended a process. */
	private readonly refused = new Set<string>();
	private turn: Promise<unknown> = Promise.resolve();
	private readonly bytes: Uint8Array;
	private readonly fileName: string;
	private readonly options: UploadReaderOptions;
	private readonly release: () => void;

	/** `openUploadReader` is what calls this, once it holds a place in the lane. */
	constructor(
		bytes: Uint8Array,
		fileName: string,
		options: UploadReaderOptions,
		release: () => void
	) {
		this.bytes = bytes;
		this.fileName = fileName;
		this.options = options;
		this.release = release;
		options.signal?.addEventListener('abort', () => this.close(), { once: true });
	}

	/** Starts a process and has it read the upload's files off its directory. Where that was
	 * done once already, failing to do it again says nothing of the upload. */
	async start(): Promise<void> {
		// Aborted between the lane's grant and here, the listener above never heard it.
		if (this.closed || this.options.signal?.aborted) throw new UploadReaderClosedError();
		try {
			this.child = new ReaderChild(
				this.options.entry ?? process.env.UPLOAD_READER_ENTRY ?? SOURCE_ENTRY,
				this.options.memoryBytes ?? MEMORY_BYTES,
				this.options.deadlineMs ?? DEADLINE_MS
			);
		} catch (error) {
			throw new UploadReaderStartError(error instanceof Error ? error.message : String(error));
		}
		let opened: OpenedUpload;
		try {
			opened = (await this.child.request({
				op: 'open',
				bytes: this.bytes,
				fileName: this.fileName
			})) as OpenedUpload;
		} catch (error) {
			if (!this.opened || error instanceof UploadReaderClosedError) throw error;
			const why = error instanceof Error ? error.message : String(error);
			const failed = new UploadReaderStartError(why);
			// It holds no archive, so nothing may be asked of it.
			this.child.kill(failed);
			this.child = undefined;
			throw failed;
		}
		this.opened = true;
		this.index = opened.kanka && kankaIndex(opened.kanka);
		this.oneNoteEnvelopes = opened.oneNoteEnvelopes;
		this.oneStoreNotebooks = opened.oneStoreNotebooks;
	}

	private call<T>(request: Exclude<ReaderRequest, { op: 'open' }>): Promise<T> {
		const run = async () => {
			if (this.closed) throw new UploadReaderClosedError();
			if (this.broken) throw this.broken;
			const entry = 'path' in request ? request.path : undefined;
			if (entry !== undefined && this.refused.has(entry)) throw new UploadTooHeavyError();
			// A process that cannot be started again is no fault of the entry being asked for.
			if (!this.child || this.child.exited) await this.start();
			try {
				return (await this.child!.request(request)) as T;
			} catch (error) {
				// The process ended over it: an entry's reading costs that entry, anything else the
				// upload.
				if (this.child!.exited) {
					if (entry === undefined) this.broken = error;
					else this.refused.add(entry);
				}
				throw error;
			}
		};
		const result = this.turn.then(run).catch((error: unknown) => {
			if (error instanceof UploadReaderError && !(error instanceof UploadReaderClosedError)) {
				this.failure ??= error;
			}
			throw error;
		});
		this.turn = result.catch(() => {});
		return result;
	}

	list(path: string): Promise<SourceEntry[]> {
		return this.call({ op: 'list', path });
	}

	read(path: string): Promise<SourceReadResult> {
		return this.call({ op: 'read', path });
	}

	readBinary(path: string): Promise<BinaryAsset> {
		return this.call({ op: 'readBinary', path });
	}

	renderPage(path: string, page: number): Promise<RenderedPage> {
		return this.call({ op: 'renderPage', path, page });
	}

	sniffEntry(path: string): Promise<UploadSniff> {
		return this.call({ op: 'sniffEntry', path });
	}

	printedOverManySections(path: string): Promise<boolean> {
		return this.call({ op: 'printedOverManySections', path });
	}

	documentsFor(playbookId: string): Promise<JobDocument[]> {
		return this.call({ op: 'documentsFor', playbookId });
	}

	kanka(): KankaIndex | null {
		return this.index;
	}

	/** What went wrong with the reading's process since this was last asked. A reading made
	 * under the model returns its errors to the model, so this is how they are still known. */
	takeFailure(): UploadReaderError | undefined {
		const { failure } = this;
		this.failure = undefined;
		return failure;
	}

	/** Ends the process and gives back its place. Safe to call again. */
	close(): void {
		if (this.closed) return;
		this.closed = true;
		this.child?.kill(new UploadReaderClosedError());
		this.release();
	}
}

/**
 * Opens an upload the way `ArchiveSourceReader.openUpload` does, in a process of its own, and
 * throws what it would have thrown.
 */
export async function openUploadReader(
	bytes: Uint8Array,
	fileName: string,
	options: UploadReaderOptions = {}
): Promise<UploadReader> {
	const owner = options.owner && `${options.job ? 'job' : 'request'}:${options.owner}`;
	const release = await readers.take(
		owner,
		options.signal,
		options.waitMs ?? (options.job ? Infinity : WAIT_MS)
	);
	const reader = new UploadReader(bytes, fileName, options, release);
	try {
		await reader.start();
	} catch (error) {
		reader.close();
		throw error;
	}
	return reader;
}
