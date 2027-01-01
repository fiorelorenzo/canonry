import { mediaStorage } from '#lib/server/media.ts';

/**
 * A stored file for an `<img src>`, or `missing` where its bytes are gone. A row whose file is
 * not there answers like an id that never existed, not 500: it is a real state (a restore, a
 * half-finished move between storage roots), and the page's own placeholder then does what it
 * does for a missing picture, instead of showing a broken bitmap.
 */
export async function mediaFileResponse(
	asset: { path: string; mimeType: string },
	missing: () => never
): Promise<Response> {
	let bytes: Uint8Array;
	try {
		bytes = await mediaStorage().read(asset.path);
	} catch (cause) {
		if ((cause as NodeJS.ErrnoException)?.code === 'ENOENT') missing();
		throw cause;
	}
	return new Response(new Uint8Array(bytes), {
		headers: {
			'content-type': asset.mimeType,
			'cache-control': 'private, max-age=31536000, immutable'
		}
	});
}
