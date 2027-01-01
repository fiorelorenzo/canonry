/**
 * LOR-1263: sound, transcript and recap answer to the world's GM side alone. A stranger, a player
 * (a viewer member) and somebody signed out get the same 404 from every route, and so does the GM
 * while recording is off. Nothing serves sound back.
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const settings = vi.hoisted(() => ({
	SESSION_RECORDING: 'on' as string | undefined,
	MEDIA_ROOT: ''
}));

vi.mock('#lib/server/runtime-env.ts', async (original) => {
	const actual = await original<typeof import('#lib/server/runtime-env.ts')>();
	return {
		env: new Proxy(
			{},
			{
				get: (_target, key: string) =>
					key === 'RECORDINGS_ENCRYPTION_KEY'
						? Buffer.alloc(32, 3).toString('base64')
						: key in settings
							? settings[key as keyof typeof settings]
							: actual.env[key]
			}
		)
	};
});

import { universe, universeMember, user } from '@canonry/db/schema';
import { db } from '#lib/server/db.ts';
import * as recordings from './+server.ts';
import * as one from './[id]/+server.ts';
import * as action from './[id]/[action]/+server.ts';
import * as chunk from './[id]/chunks/[track]/[segment]/[seq]/+server.ts';
import * as transcript from './[id]/transcript/+server.ts';

const slug = `rec-${randomUUID()}`;
const ids = { gm: randomUUID(), player: randomUUID(), stranger: randomUUID() };
let recordingId: string;

beforeAll(async () => {
	settings.MEDIA_ROOT = mkdtempSync(path.join(tmpdir(), 'canonry-rec-'));
	for (const id of Object.values(ids)) {
		await db()
			.insert(user)
			.values({ id, name: 'Someone', email: `${id}@canonry.invalid` });
	}
	const [world] = await db()
		.insert(universe)
		.values({ ownerUserId: ids.gm, name: 'Table', slug, kind: 'homebrew' })
		.returning();
	await db()
		.insert(universeMember)
		.values({ universeId: world!.id, userId: ids.player, role: 'viewer' });
	const response = await call(recordings.POST, ids.gm, {
		method: 'POST',
		body: { source: 'live', language: 'en', newSessionName: 'Session 1' }
	});
	recordingId = ((await response.json()) as { id: string }).id;
});

type Handler = (event: never) => unknown;

async function call(
	handler: unknown,
	userId: string | null,
	input: { method?: string; body?: unknown; params?: Record<string, string> } = {}
): Promise<Response> {
	const event = {
		params: { universe: slug, ...input.params },
		locals: { user: userId ? { id: userId } : null, locale: 'en' },
		request: new Request('http://localhost/', {
			method: input.method ?? 'GET',
			...(input.body ? { body: JSON.stringify(input.body) } : {})
		})
	};
	return (await (handler as Handler)(event as never)) as Response;
}

const routes = (): [string, unknown, Parameters<typeof call>[2]][] => {
	const params = { id: recordingId };
	return [
		['list', recordings.GET, {}],
		['create', recordings.POST, { method: 'POST', body: { source: 'live', language: 'en' } }],
		['state', one.GET, { params }],
		['delete', one.DELETE, { method: 'DELETE', body: { keepQuotes: false }, params }],
		['action', action.POST, { method: 'POST', params: { ...params, action: 'start' } }],
		['transcript', transcript.GET, { params }],
		['delete transcript', transcript.DELETE, { method: 'DELETE', params }],
		[
			'chunk',
			chunk.PUT,
			{ method: 'PUT', body: 'sound', params: { ...params, track: '0', segment: '0', seq: '0' } }
		]
	];
};

describe('recording routes', () => {
	it.each([
		['signed out', null],
		['a stranger', ids.stranger],
		['a player', ids.player]
	])('answer 404 to %s', async (_who, userId) => {
		for (const [name, handler, input] of routes()) {
			await expect(call(handler, userId, input), name).rejects.toMatchObject({ status: 404 });
		}
	});

	it('answer 404 to the GM while recording is off', async () => {
		settings.SESSION_RECORDING = undefined;
		try {
			for (const [name, handler, input] of routes()) {
				await expect(call(handler, ids.gm, input), name).rejects.toMatchObject({ status: 404 });
			}
		} finally {
			settings.SESSION_RECORDING = 'on';
		}
	});

	it('answer the GM, and send no sound back', async () => {
		const response = await call(one.GET, ids.gm, { params: { id: recordingId } });
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ id: recordingId, state: 'draft' });
		expect(Object.keys(chunk)).toEqual(['PUT']);
	});
});
