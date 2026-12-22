/**
 * How large a request body each route takes (LOR-1702). adapter-node has one limit for the
 * whole server, which `docker/Dockerfile` raises to fit the largest upload, so every other
 * route is held here, by counting the bytes that arrive: a chunked body carries no
 * `Content-Length` to judge it by.
 */
import { error, json, type RequestEvent } from '@sveltejs/kit';
import { messages } from '#lib/i18n/index.ts';
import {
	MAX_IMAGE_UPLOAD_BYTES,
	MAX_IMAGE_UPLOAD_MB,
	MAX_IMPORT_UPLOAD_BYTES,
	MAX_IMPORT_UPLOAD_MB
} from '#lib/upload-limits.ts';

/** adapter-node's own default, which is what every route had before this. */
export const DEFAULT_BODY_LIMIT_BYTES = 512 * 1024;
/** Room for the multipart boundaries, headers and the form's other fields. */
export const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

const IMPORT_ROUTES = new Set(['/onboarding/import', '/w/[universe]/import']);
const IMAGE_ROUTE = '/w/[universe]/e/[slug]/media/upload';

/** The raised limit of an upload route, for a signed-in caller only. */
function uploadRoute(event: RequestEvent): { bytes: number; refusal: string } | null {
	if (!event.locals.user) return null;
	const t = messages(event.locals.locale);
	const id = event.route.id;
	// Only the `?/upload` action of an import page carries the file.
	if (id !== null && IMPORT_ROUTES.has(id) && event.url.searchParams.has('/upload')) {
		return {
			bytes: MAX_IMPORT_UPLOAD_BYTES,
			refusal: t.import.upload.errors.tooLarge(MAX_IMPORT_UPLOAD_MB)
		};
	}
	if (id === IMAGE_ROUTE) {
		return {
			bytes: MAX_IMAGE_UPLOAD_BYTES,
			refusal: t.entry.media.upload.tooLarge(MAX_IMAGE_UPLOAD_MB)
		};
	}
	return null;
}

function refuse(event: RequestEvent, message: string): Response {
	// An enhanced form reads an action result, anything else reads SvelteKit's own error.
	if (event.request.headers.get('x-sveltekit-action') === 'true') {
		return json({ type: 'error', error: { message } }, { status: 413 });
	}
	error(413, message);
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

/**
 * Holds `event.request`'s body to its route's limit. Returns the refusal to answer with, or
 * `null` after putting a request whose body is within it in `event.request`'s place.
 */
export async function holdBodyLimit(event: RequestEvent): Promise<Response | null> {
	const { request } = event;
	if (!request.body) return null;

	const upload = uploadRoute(event);
	const limit = upload ? upload.bytes + MULTIPART_OVERHEAD_BYTES : DEFAULT_BODY_LIMIT_BYTES;
	const message = upload?.refusal ?? messages(event.locals.locale).errorPage.requestTooLarge;
	// The header only ever refuses: it never lets a body through uncounted.
	if (Number(request.headers.get('content-length')) > limit) return refuse(event, message);

	const body = upload
		? countWithin(request.body, limit, message)
		: await readWithin(request.body, limit);
	if (body === null) return refuse(event, message);

	const held = new Request(request.url, {
		method: request.method,
		headers: request.headers,
		signal: request.signal,
		body,
		duplex: 'half'
	} as RequestInit);
	// `request` is read-only to the type, and the one object every later reader goes through.
	Object.assign(event, { request: held });
	return null;
}
