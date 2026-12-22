import { readFileSync } from 'node:fs';
import type { RequestEvent } from '@sveltejs/kit';
import { DEFAULT_ARCHIVE_LIMITS } from '@canonry/import';
import { describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE_UPLOAD_BYTES, MAX_IMPORT_UPLOAD_BYTES } from '#lib/upload-limits.ts';
import {
	DEFAULT_BODY_LIMIT_BYTES,
	MULTIPART_OVERHEAD_BYTES,
	UPLOAD_DEADLINE_MS,
	UPLOAD_IDLE_MS,
	UPLOAD_MIN_BYTES_PER_SECOND,
	UPLOAD_RATE_GRACE_MS,
	withinBodyLimit
} from './body-limit.ts';
import { REQUEST_DEADLINE_MS } from '../../../server/deadline.js';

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
	options: {
		signedIn?: boolean;
		user?: string;
		search?: string;
		headers?: Record<string, string>;
	} = {}
) {
	const url = new URL(`http://canonry.invalid/x${options.search ?? ''}`);
	return {
		route: { id: routeId },
		url,
		locals: {
			locale: 'en',
			user: (options.signedIn ?? true) ? { id: options.user ?? 'u1' } : null
		},
		request: new Request(url, {
			method: 'POST',
			headers: options.headers,
			body,
			duplex: 'half'
		} as RequestInit)
	} as unknown as RequestEvent;
}

/** Reads what the guard let through, as a route would. */
const read = (event: RequestEvent) => async () =>
	Response.json({ read: (await event.request.arrayBuffer()).byteLength });

/** The status the caller would see, or how much of the body reached the route. */
async function outcome(event: RequestEvent): Promise<number | { read: number }> {
	try {
		const response = await withinBodyLimit(event, read(event));
		return response.ok ? ((await response.json()) as { read: number }) : response.status;
	} catch (err) {
		return (err as { status: number }).status;
	}
}

/** An image upload of 1 MB by `user` whose route does not answer until `finish` is called. */
function held(user: string) {
	const { promise, resolve } = Promise.withResolvers<void>();
	const event = post('/w/[universe]/e/[slug]/media/upload', streamed(MB), { user });
	const response = withinBodyLimit(event, async () => {
		await promise;
		return new Response('done');
	});
	return { finish: () => (resolve(), response) };
}

/** Whether a large upload by `user` is let in now. */
const admitted = async (user: string) =>
	(await outcome(post('/w/[universe]/e/[slug]/media/upload', streamed(MB), { user }))) !== 429;

describe('withinBodyLimit (LOR-1702)', () => {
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
			['/onboarding', '?universe=w&/upload'],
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

	it('takes the first screen’s upload, a first import over 512 KB included', async () => {
		const event = post('/onboarding', streamed(2 * MB), { search: '?/upload' });
		expect(await outcome(event)).toEqual({ read: 2 * MB });
	});

	it('gives longer to arrive to an upload it accepted, and to nothing else', async () => {
		const extended = async (routeId: string, options: Parameters<typeof post>[2]) => {
			const extendDeadline = vi.fn();
			const event = post(routeId, streamed(MB), options);
			Object.assign(event, { platform: { req: { extendDeadline, complete: true } } });
			await outcome(event);
			return extendDeadline.mock.calls;
		};

		expect(await extended('/onboarding', { search: '?/upload' })).toEqual([[UPLOAD_DEADLINE_MS]]);
		expect(await extended('/onboarding', { search: '?/upload', signedIn: false })).toEqual([]);
		expect(await extended('/onboarding', { search: '?/start' })).toEqual([]);
		expect(await extended('/auth/sign-in', {})).toEqual([]);

		const busy = held('busy');
		expect(await extended('/onboarding', { search: '?/upload', user: 'busy' })).toEqual([]);
		await busy.finish();
	});

	it('goes by the action SvelteKit runs, the first key that starts with a slash', async () => {
		const event = post('/w/[universe]/import', streamed(MB), { search: '?/start&/upload' });
		expect(await outcome(event)).toBe(413);
	});

	it('takes the longer deadline back when the body is still on its way at the end', async () => {
		const extendDeadline = vi.fn();
		const event = post('/w/[universe]/import', streamed(MB), { search: '?/upload', user: 'v' });
		Object.assign(event, { platform: { req: { extendDeadline, complete: false } } });
		// A route that refuses without reading the body.
		await withinBodyLimit(event, () => new Response(null, { status: 403 }));
		expect(extendDeadline.mock.calls).toEqual([[UPLOAD_DEADLINE_MS], [REQUEST_DEADLINE_MS]]);
	});

	/** A large upload bringing `bytes` every `everyMs`, `total` in all. */
	function paced(user: string, bytes: number, everyMs: number, total: number) {
		let sent = 0;
		const body = new ReadableStream<Uint8Array>({
			async pull(controller) {
				if (sent >= total) return controller.close();
				const { promise, resolve } = Promise.withResolvers<void>();
				setTimeout(resolve, everyMs);
				await promise;
				sent += bytes;
				controller.enqueue(new Uint8Array(bytes));
			}
		});
		return outcome(post('/w/[universe]/e/[slug]/media/upload', body, { user }));
	}

	it('gives up a large body that trickles, however steadily, and keeps a slow one', async () => {
		vi.useFakeTimers();
		try {
			const trickle = paced('trickle', 1, UPLOAD_IDLE_MS - 1000, 100);
			await vi.advanceTimersByTimeAsync(3 * UPLOAD_RATE_GRACE_MS);
			expect(await trickle).toBe(408);

			// Twice the floor, for longer than the grace.
			const bytes = 2 * UPLOAD_MIN_BYTES_PER_SECOND;
			const total = (bytes * (2 * UPLOAD_RATE_GRACE_MS)) / 1000;
			const slow = paced('slow', bytes, 1000, total);
			await vi.advanceTimersByTimeAsync(3 * UPLOAD_RATE_GRACE_MS);
			expect(await slow).toEqual({ read: total });
		} finally {
			vi.useRealTimers();
		}
		expect(await admitted('trickle')).toBe(true);
	});

	it('gives up a large body that stops arriving, and frees its place', async () => {
		vi.useFakeTimers();
		try {
			const silent = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => {}) });
			const event = post('/w/[universe]/e/[slug]/media/upload', silent, { user: 'quiet' });
			const result = outcome(event);
			await vi.advanceTimersByTimeAsync(UPLOAD_IDLE_MS + 1);
			expect(await result).toBe(408);
		} finally {
			vi.useRealTimers();
		}
		expect(await admitted('quiet')).toBe(true);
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
		const refusal = await withinBodyLimit(event, read(event));
		expect(refusal.status).toBe(413);
		expect(await refusal.json()).toEqual({
			type: 'error',
			error: { message: expect.stringContaining('100 MB') }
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

describe('large uploads in flight (LOR-1702)', () => {
	it('takes one per account and two in the process, and says so on the refusal', async () => {
		const first = held('a');
		expect(await admitted('a')).toBe(false);
		const second = held('b');
		const refusal = await withinBodyLimit(
			post('/w/[universe]/e/[slug]/media/upload', streamed(MB), { user: 'c' }),
			async () => new Response('not reached')
		);
		expect(refusal.status).toBe(429);
		expect(await refusal.json()).toEqual({
			message: 'Another upload is arriving. Try again in a moment.'
		});

		await first.finish();
		expect(await admitted('c')).toBe(true);
		await second.finish();
	});

	it('lets a small upload and an ordinary request through while both places are taken', async () => {
		const first = held('a');
		const second = held('b');
		const small = post('/w/[universe]/e/[slug]/media/upload', streamed(1000), {
			user: 'c',
			headers: { 'content-length': '1000' }
		});
		expect(await outcome(small)).toEqual({ read: 1000 });
		expect(await outcome(post('/mcp', streamed(1000), { user: 'a' }))).toEqual({ read: 1000 });
		await first.finish();
		await second.finish();
	});

	it('frees the place of a body refused part way, cut off, or whose route failed', async () => {
		const tooLarge = post(
			'/w/[universe]/e/[slug]/media/upload',
			streamed(MAX_IMAGE_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES + 1),
			{ user: 'a' }
		);
		expect(await outcome(tooLarge)).toBe(413);
		expect(await admitted('a')).toBe(true);

		// What the server does to the body of a client that goes away or is timed out.
		const cut = post(
			'/w/[universe]/e/[slug]/media/upload',
			new ReadableStream<Uint8Array>({
				start: (controller) => controller.error(new Error('Request closed'))
			}),
			{ user: 'a' }
		);
		await expect(withinBodyLimit(cut, read(cut))).rejects.toThrow('Request closed');
		expect(await admitted('a')).toBe(true);

		const failing = post('/w/[universe]/e/[slug]/media/upload', streamed(MB), { user: 'a' });
		await expect(
			withinBodyLimit(failing, () => Promise.reject(new Error('the route broke')))
		).rejects.toThrow('the route broke');
		expect(await admitted('a')).toBe(true);
	});
});
