import { readFileSync } from 'node:fs';
import type { RequestEvent } from '@sveltejs/kit';
import { DEFAULT_ARCHIVE_LIMITS } from '@canonry/import';
import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_UPLOAD_BYTES, MAX_IMPORT_UPLOAD_BYTES } from '#lib/upload-limits.ts';
import { DEFAULT_BODY_LIMIT_BYTES, MULTIPART_OVERHEAD_BYTES, holdBodyLimit } from './body-limit.ts';

const MB = 1024 * 1024;

/** A body of `bytes` bytes arriving in 64 KB pieces, with no `Content-Length`. */
function streamed(bytes: number) {
	const chunk = new Uint8Array(64 * 1024);
	let sent = 0;
	return new ReadableStream<Uint8Array>({
		pull(controller) {
			if (sent >= bytes) return controller.close();
			const next = chunk.subarray(0, Math.min(chunk.length, bytes - sent));
			sent += next.length;
			controller.enqueue(next);
		}
	});
}

function post(
	routeId: string,
	body: ReadableStream<Uint8Array>,
	options: { signedIn?: boolean; search?: string; headers?: Record<string, string> } = {}
) {
	const url = new URL(`http://canonry.invalid/x${options.search ?? ''}`);
	return {
		route: { id: routeId },
		url,
		locals: { locale: 'en', user: (options.signedIn ?? true) ? { id: 'u1' } : null },
		request: new Request(url, {
			method: 'POST',
			headers: options.headers,
			body,
			duplex: 'half'
		} as RequestInit)
	} as unknown as RequestEvent;
}

/** The status the caller would see, after reading whatever the guard let through. */
async function outcome(event: RequestEvent): Promise<number | { read: number }> {
	try {
		const refusal = await holdBodyLimit(event);
		if (refusal) return refusal.status;
		return { read: (await event.request.arrayBuffer()).byteLength };
	} catch (err) {
		return (err as { status: number }).status;
	}
}

describe('holdBodyLimit (LOR-1702)', () => {
	it('hands an ordinary route its body, up to 512 KB, unchanged', async () => {
		const event = post('/auth/sign-in', streamed(DEFAULT_BODY_LIMIT_BYTES), { signedIn: false });
		expect(await outcome(event)).toEqual({ read: DEFAULT_BODY_LIMIT_BYTES });
	});

	it('refuses a larger body that declares no length, signed in or not', async () => {
		for (const signedIn of [false, true]) {
			const event = post('/auth/sign-in', streamed(DEFAULT_BODY_LIMIT_BYTES + 1), { signedIn });
			expect(await outcome(event)).toBe(413);
		}
	});

	it('stops reading once over the limit, so memory never holds the rest', async () => {
		let pulled = 0;
		const endless = new ReadableStream<Uint8Array>({
			pull(controller) {
				pulled += 64 * 1024;
				controller.enqueue(new Uint8Array(64 * 1024));
			}
		});
		expect(await outcome(post('/mcp', endless, { signedIn: false }))).toBe(413);
		expect(pulled).toBeLessThan(2 * DEFAULT_BODY_LIMIT_BYTES);
	});

	it('lets a signed-in upload through on the three upload routes', async () => {
		for (const [routeId, search] of [
			['/onboarding/import', '?universe=w&/upload'],
			['/w/[universe]/import', '?/upload'],
			['/w/[universe]/e/[slug]/media/upload', '']
		]) {
			expect(await outcome(post(routeId!, streamed(2 * MB), { search }))).toEqual({
				read: 2 * MB
			});
		}
	});

	it('keeps 512 KB for a signed-out upload and for the other actions of an import page', async () => {
		const signedOut = post('/w/[universe]/import', streamed(MB), {
			search: '?/upload',
			signedIn: false
		});
		const otherAction = post('/w/[universe]/import', streamed(MB), { search: '?/start' });
		expect(await outcome(signedOut)).toBe(413);
		expect(await outcome(otherAction)).toBe(413);
	});

	it('holds an image upload to its own cap', async () => {
		const over = MAX_IMAGE_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES + 1;
		const event = post('/w/[universe]/e/[slug]/media/upload', streamed(over));
		expect(await outcome(event)).toBe(413);
	});

	it('answers an enhanced form with an action error that names the cap', async () => {
		const event = post('/w/[universe]/import', streamed(1), {
			search: '?/upload',
			headers: {
				'x-sveltekit-action': 'true',
				'content-length': String(MAX_IMPORT_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES + 1)
			}
		});
		const refusal = await holdBodyLimit(event);
		expect(refusal?.status).toBe(413);
		expect(await refusal?.json()).toEqual({
			type: 'error',
			error: { message: expect.stringContaining('200 MB') }
		});
	});

	it('agrees with the import engine and leaves room for the upload in the image', () => {
		expect(DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes).toBe(MAX_IMPORT_UPLOAD_BYTES);
		const dockerfile = readFileSync(
			new URL('../../../../../docker/Dockerfile', import.meta.url),
			'utf8'
		);
		const megabytes = Number(/BODY_SIZE_LIMIT=(\d+)M\b/.exec(dockerfile)?.[1]);
		expect(megabytes * MB).toBeGreaterThanOrEqual(
			MAX_IMPORT_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES
		);
	});
});
