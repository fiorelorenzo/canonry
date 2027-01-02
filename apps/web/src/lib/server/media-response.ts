import { createHash } from 'node:crypto';
import { PictureTooLargeError } from '@canonry/media';
import { mediaStorage } from '#lib/server/media.ts';

/**
 * A stored file for an `<img src>`, or `missing` where its bytes are gone. A row whose file is
 * not there answers like an id that never existed, not 500: it is a real state (a restore, a
 * half-finished move between storage roots), and the page's own placeholder then does what it
 * does for a missing picture, instead of showing a broken bitmap. With `?size=thumb` it is the
 * small square the map puts on a token (LOR-2261).
 *
 * A stored file never changes, so a browser keeps it. Where who may see it does (`revalidate`, a
 * player's request), the browser asks again every time and is told it may keep its copy, or, once
 * the picture is hidden, that there is none (LOR-2272).
 */
export async function mediaFileResponse(
	asset: { path: string; mimeType: string },
	missing: () => never,
	url: URL,
	revalidate?: Request
): Promise<Response> {
	const thumb = url.searchParams.get('size') === 'thumb' && asset.mimeType.startsWith('image/');
	const headers: Record<string, string> = {
		'cache-control': revalidate ? 'private, no-cache' : 'private, max-age=31536000, immutable'
	};
	if (revalidate) {
		headers.etag = `"${createHash('sha256').update(`${asset.path}|${thumb}`).digest('base64url')}"`;
		if (revalidate.headers.get('if-none-match') === headers.etag) {
			return new Response(null, { status: 304, headers });
		}
	}
	let bytes: Uint8Array;
	try {
		bytes = await (thumb ? mediaStorage().thumbnail(asset.path) : mediaStorage().read(asset.path));
	} catch (cause) {
		// A picture too large to shrink leaves the token as it is.
		if ((cause as NodeJS.ErrnoException)?.code === 'ENOENT') missing();
		if (cause instanceof PictureTooLargeError) missing();
		throw cause;
	}
	return new Response(new Uint8Array(bytes), {
		headers: { ...headers, 'content-type': thumb ? 'image/webp' : asset.mimeType }
	});
}
