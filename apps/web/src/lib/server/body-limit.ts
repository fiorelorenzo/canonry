/**
 * How large a request body each route takes (LOR-1702). adapter-node has one limit for the
 * whole server, which `docker/Dockerfile` raises to fit the largest upload, so every other
 * route is held here, by counting the bytes that arrive: a chunked body carries no
 * `Content-Length` to judge it by.
 */
import { MAX_RULES_PAGE_CHARS, sessionLimits } from '@canonry/import';
import { error, json, type RequestEvent } from '@sveltejs/kit';
import { messages } from '#lib/i18n/index.ts';
import {
	MAX_IMAGE_UPLOAD_BYTES,
	MAX_IMAGE_UPLOAD_MB,
	MAX_IMPORT_UPLOAD_BYTES,
	MAX_IMPORT_UPLOAD_MB
} from '#lib/upload-limits.ts';
import { LARGE_BYTES, takeLargeSlot } from './large-work.ts';
import { REQUEST_DEADLINE_MS, type TimedRequest } from '../../../server/deadline.js';

/** adapter-node's own default, which is what every route had before this. */
export const DEFAULT_BODY_LIMIT_BYTES = LARGE_BYTES;
/** How long a large body may bring nothing before it is given up: a silent one would hold its
 * place for as long as the server lets a request take. */
export const UPLOAD_IDLE_MS = 30_000;
/** How long an accepted upload has to arrive: 100 MB at about half a megabit a second. */
export const UPLOAD_DEADLINE_MS = 30 * 60_000;
/** What a large body has to average once it has had `UPLOAD_RATE_GRACE_MS`: a byte now and then
 * would otherwise hold a place for the whole deadline. */
export const UPLOAD_MIN_BYTES_PER_SECOND = 20 * 1024;
export const UPLOAD_RATE_GRACE_MS = 60_000;
/** Room for the multipart boundaries, headers and the form's other fields. */
export const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

/** A rules page is saved by a form, which encodes one character in up to nine bytes. */
export const RULES_BODY_LIMIT_BYTES = MAX_RULES_PAGE_CHARS * 9 + 64 * 1024;
const RULES_ROUTES = new Set(['/w/[universe]/rules/new', '/w/[universe]/rules/[id]/edit']);

const IMPORT_ROUTES = new Set(['/onboarding', '/w/[universe]/import']);
const IMAGE_ROUTE = '/w/[universe]/e/[slug]/media/upload';
/** One chunk of a recording, or one slice of an uploaded file (LOR-1265). */
const CHUNK_ROUTE = '/w/[universe]/recordings/[id]/chunks/[track]/[segment]/[seq]';

/** The raised limit of an upload route, for a signed-in caller only. */
function uploadRoute(event: RequestEvent): { bytes: number; refusal: string } | null {
	if (!event.locals.user) return null;
	const t = messages(event.locals.locale);
	const id = event.route.id;
	// Only the `?/upload` action of an import page carries the file, and the action SvelteKit
	// runs is the first key that starts with a slash.
	const action = [...event.url.searchParams.keys()].find((key) => key.startsWith('/'));
	if (id !== null && IMPORT_ROUTES.has(id) && action === '/upload') {
		return {
			bytes: MAX_IMPORT_UPLOAD_BYTES,
			refusal: t.import.upload.errors.tooLarge(MAX_IMPORT_UPLOAD_MB)
		};
	}
	if (id === CHUNK_ROUTE) {
		return { bytes: sessionLimits.MAX_CHUNK_BYTES, refusal: t.errorPage.requestTooLarge };
	}
	if (id === IMAGE_ROUTE) {
		return {
			bytes: MAX_IMAGE_UPLOAD_BYTES,
			refusal: t.entry.media.upload.tooLarge(MAX_IMAGE_UPLOAD_MB)
		};
	}
	return null;
}

function refuse(event: RequestEvent, status: 413 | 429, message: string): Response {
	// A page read by a person gets the error page, an enhanced form an action result, and
	// anything else the message.
	if (event.request.headers.get('x-sveltekit-action') === 'true') {
		return json({ type: 'error', error: { message } }, { status });
	}
	if (event.request.headers.get('accept')?.includes('text/html')) error(status, message);
	return json({ message }, { status });
}

/** The whole body, or `null` once it is over `limit`. The rest is discarded by the server. */
async function readWithin(body: ReadableStream<Uint8Array>, limit: number) {
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return Buffer.concat(chunks, size);
		size += value.byteLength;
		if (size > limit) return null;
		chunks.push(value);
	}
}

/** The same count on a body too large to read ahead: it fails whoever is reading it. */
function countWithin(body: ReadableStream<Uint8Array>, limit: number, message: string) {
	let size = 0;
	return body.pipeThrough(
		new TransformStream<Uint8Array, Uint8Array>({
			transform(chunk, controller) {
				size += chunk.byteLength;
				if (size > limit) error(413, message);
				controller.enqueue(chunk);
			}
		})
	);
}

/** `body`, given up when a large one brings nothing for `UPLOAD_IDLE_MS`, or averages too
 * little since it was first read. The wait is timed only while somebody is reading. */
function whileArriving(body: ReadableStream<Uint8Array>, message: string) {
	const reader = body.getReader();
	const giveUp = (): never => {
		void reader.cancel().catch(() => {});
		error(408, message);
	};
	let started: number | undefined;
	let received = 0;
	return new ReadableStream<Uint8Array>({
		async pull(controller) {
			started ??= Date.now();
			let timer: NodeJS.Timeout | undefined;
			const silent = new Promise<'silent'>((resolve) => {
				timer = setTimeout(() => resolve('silent'), UPLOAD_IDLE_MS);
			});
			const next = await Promise.race([reader.read(), silent]).finally(() => clearTimeout(timer));
			if (next === 'silent') giveUp();
			else if (next.done) controller.close();
			else {
				received += next.value.byteLength;
				const elapsed = Date.now() - started;
				if (
					elapsed > UPLOAD_RATE_GRACE_MS &&
					received < (elapsed / 1000) * UPLOAD_MIN_BYTES_PER_SECOND
				) {
					giveUp();
				}
				controller.enqueue(next.value);
			}
		},
		cancel: (reason) => reader.cancel(reason)
	});
}

function replaceBody(event: RequestEvent, body: BodyInit): void {
	const { request } = event;
	const held = new Request(request.url, {
		method: request.method,
		headers: request.headers,
		signal: request.signal,
		body,
		duplex: 'half'
	} as RequestInit);
	// `request` is read-only to the type, and the one object every later reader goes through.
	Object.assign(event, { request: held });
}

/** Whether an upload's request is one the guard takes a place for. One that declares no length
 * may be large, so it counts as large. */
export function arrivesLarge(request: Request): boolean {
	const declared = request.headers.get('content-length');
	return declared === null || Number(declared) > DEFAULT_BODY_LIMIT_BYTES;
}

/**
 * Answers the request with `serve`, its body held to its route's limit, or refuses it.
 */
export async function withinBodyLimit(
	event: RequestEvent,
	serve: () => Response | Promise<Response>
): Promise<Response> {
	const { request } = event;
	if (!request.body) return serve();

	const upload = uploadRoute(event);
	const limit = upload
		? upload.bytes + MULTIPART_OVERHEAD_BYTES
		: event.locals.user && event.route.id && RULES_ROUTES.has(event.route.id)
			? RULES_BODY_LIMIT_BYTES
			: DEFAULT_BODY_LIMIT_BYTES;
	const t = messages(event.locals.locale).errorPage;
	const message = upload?.refusal ?? t.requestTooLarge;
	// The header only ever refuses: it never lets a body through uncounted.
	const declared = request.headers.get('content-length');
	if (Number(declared) > limit) return refuse(event, 413, message);

	if (!upload) {
		const body = await readWithin(request.body, limit);
		if (body === null) return refuse(event, 413, message);
		replaceBody(event, body);
		return serve();
	}

	const large = arrivesLarge(request);
	const release = large ? takeLargeSlot(event.locals.user!.id) : null;
	if (large && !release) return refuse(event, 429, t.uploadBusy);
	// Only an upload that was accepted gets longer than any other request to arrive (LOR-1706).
	// `platform` is adapter-node's, and absent under `vite dev`.
	const connection = event.platform?.req as TimedRequest | undefined;
	if (release) connection?.extendDeadline?.(UPLOAD_DEADLINE_MS);
	const counted = countWithin(request.body, limit, message);
	replaceBody(event, large ? whileArriving(counted, t.uploadStalled) : counted);
	if (!release) return serve();

	// Held until the answer exists, not until the body has arrived: the work on it is what
	// costs memory. A client that goes away, or is timed out, errors the body, which ends
	// `serve` too.
	try {
		return await serve();
	} finally {
		release();
		// Answered without reading the body: the place is gone, and so is the longer deadline.
		if (connection && !connection.complete) connection.extendDeadline?.(REQUEST_DEADLINE_MS);
	}
}
