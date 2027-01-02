/** LOR-2284: the recording routes of one world, as the browser calls them. */
import type { RecordingState } from '@canonry/db/schema';
import type { Queued, Reply } from './outbox.ts';

export type Source = 'live' | 'audio' | 'tracks' | 'transcript';

export interface ConsentEntry {
	id: string;
	name: string;
	how: 'own_device' | 'said_aloud' | 'gm_attests';
	agreed: boolean;
	answeredAt: string;
	withdrawnAt: string | null;
	askAgain: boolean;
}

export interface Status {
	id: string;
	sessionEntityId: string | null;
	source: Source;
	state: RecordingState;
	language: 'it' | 'en';
	consentCode: string;
	startedAt: string | null;
	consent: {
		block: 'noAnswer' | 'refused' | 'withdrawn' | null;
		answers: ConsentEntry[];
	};
	events: {
		kind: 'mark' | 'note' | 'pause' | 'gap';
		atMs: number;
		endMs: number | null;
		/** A note's words; `consent` on the pause an answer opened. */
		text?: string | null;
	}[];
	received: { track: number; segment: number; chunks: number }[];
	wording: { words: { saidAloud: { gm: string; each: string } } };
}

export interface RecordingList {
	recordings: {
		id: string;
		sessionEntityId: string | null;
		source: Source;
		state: RecordingState;
		createdAt: string;
	}[];
	/** Credits per started hour. */
	prices: { transcribe: number; recap: number };
	aiOn: boolean;
}

export class ApiError extends Error {
	constructor(
		readonly status: number,
		readonly code: string | undefined,
		message: string
	) {
		super(message);
		this.name = 'ApiError';
	}
}

export interface Api {
	list(world: string): Promise<RecordingList | null>;
	create(
		world: string,
		input: {
			source: Source;
			language: 'it' | 'en';
			sessionEntityId: string | null;
			newSessionName: string | null;
		}
	): Promise<{ id: string; consentPath: string }>;
	status(world: string, id: string): Promise<Status>;
	act<T = unknown>(
		world: string,
		id: string,
		action: string,
		body?: Record<string, unknown>
	): Promise<T>;
	/** One item of the line, as its request, for the account that captured it. Throws when nothing
	 * answers. */
	send(queued: Queued, account: string): Promise<Reply>;
}

const base = (world: string) => `/w/${encodeURIComponent(world)}/recordings`;

async function answer<T>(response: Response): Promise<T> {
	if (response.ok) return (await response.json()) as T;
	const refusal = (await response.json().catch(() => ({}))) as {
		code?: string;
		message?: string;
	};
	throw new ApiError(response.status, refusal.code, refusal.message ?? '');
}

const json = (body: unknown): RequestInit => ({
	method: 'POST',
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify(body ?? {})
});

const hex = (buffer: ArrayBuffer) =>
	[...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export const httpApi: Api = {
	async list(world) {
		const response = await fetch(base(world), { headers: { accept: 'application/json' } });
		// Off for this stack, or not the GM's world: nothing of recording shows.
		if (response.status === 404) return null;
		return answer(response);
	},
	create: async (world, input) => answer(await fetch(base(world), json(input))),
	status: async (world, id) => answer(await fetch(`${base(world)}/${id}`)),
	act: async (world, id, action, body) =>
		answer(await fetch(`${base(world)}/${id}/${action}`, json(body))),
	async send({ recordingId, world, item }, account) {
		const response =
			item.kind === 'event'
				? await fetch(`${base(world)}/${recordingId}/${item.action}`, {
						...json(item.body),
						headers: { 'content-type': 'application/json', 'x-account': account },
						signal: AbortSignal.timeout(30_000)
					})
				: await fetch(
						`${base(world)}/${recordingId}/chunks/${item.track}/${item.segment}/${item.seq}`,
						{
							method: 'PUT',
							headers: {
								'content-type': 'application/octet-stream',
								'x-account': account,
								'x-start-ms': String(item.startMs),
								...(item.fromMs === undefined ? {} : { 'x-from-ms': String(item.fromMs) }),
								...(item.toMs === undefined ? {} : { 'x-to-ms': String(item.toMs) }),
								...(item.holder ? { 'x-holder': item.holder } : {}),
								...(item.name ? { 'x-name': encodeURIComponent(item.name) } : {}),
								'x-sha256': hex(await crypto.subtle.digest('SHA-256', item.bytes))
							},
							body: item.bytes,
							signal: AbortSignal.timeout(60_000)
						}
					);
		const body = (await response.json().catch(() => ({}))) as { code?: string; state?: string };
		return { status: response.status, code: body.code, state: body.state };
	}
};
