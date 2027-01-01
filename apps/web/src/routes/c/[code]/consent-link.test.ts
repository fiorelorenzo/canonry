/** LOR-1263: a player's own link takes their answer back, with no cookie, once the evening is
 * long over. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/runtime-env.ts', async (original) => {
	const actual = await original<typeof import('#lib/server/runtime-env.ts')>();
	return {
		env: new Proxy(
			{},
			{
				get: (_target, key: string) =>
					key === 'RECORDINGS_ENCRYPTION_KEY'
						? Buffer.alloc(32, 3).toString('base64')
						: key === 'SESSION_RECORDING'
							? 'on'
							: actual.env[key]
			}
		)
	};
});

import { eq } from '@canonry/db';
import { recording, recordingConsent, universe, user } from '@canonry/db/schema';
import { createRecording } from '@canonry/import';
import { db } from '#lib/server/db.ts';
import { sessionStore } from '#lib/server/recordings.ts';
import { actions, load } from './+page.server.ts';

const jar = () => {
	const kept = new Map<string, string>();
	return {
		get: (name: string) => kept.get(name),
		set: (name: string, value: string) => void kept.set(name, value)
	};
};

function event(code: string, cookies: ReturnType<typeof jar>, form?: Record<string, string>) {
	return {
		params: { code },
		cookies,
		locals: { locale: 'en', user: null },
		setHeaders: () => {},
		url: new URL(`http://localhost/c/${code}`),
		request: new Request(
			'http://localhost/',
			form ? { method: 'POST', body: new URLSearchParams(form) } : {}
		)
	} as never;
}

const redirected = (action: unknown) =>
	Promise.resolve(action).then(
		() => undefined,
		(thrown: { location: string }) => thrown.location
	);

interface Loaded {
	answers: { name: string; agreed: boolean; receipt: string; link: string }[];
}

async function recordingRow() {
	const userId = randomUUID();
	await db()
		.insert(user)
		.values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
	const [world] = await db()
		.insert(universe)
		.values({ ownerUserId: userId, name: 'Table', slug: `link-${userId}`, kind: 'homebrew' })
		.returning();
	return createRecording(sessionStore(), {
		universeId: world!.id,
		userId,
		source: 'live',
		language: 'en',
		newSessionName: 'Session 1'
	});
}

describe('the link a player keeps', () => {
	it('opens on another device, long after, and no address carries the receipt', async () => {
		const row = await recordingRow();
		const path = `/c/${row.consentCode}`;
		const phone = jar();
		const after = await redirected(
			actions.answer!(event(row.consentCode, phone, { name: 'Ada', agreed: 'yes' }))
		);
		expect(after).toBe(path);
		const [mine] = ((await load(event(row.consentCode, phone))) as Loaded).answers;
		const link = new URL(mine!.link);
		expect(link.pathname + link.search).toBe(path);
		expect(link.hash).toBe(`#k=${mine!.receipt}`);

		await db().update(recording).set({ state: 'done' }).where(eq(recording.id, row.id));
		const laptop = jar();
		const opened = await redirected(
			actions.open!(event(row.consentCode, laptop, { k: mine!.receipt }))
		);
		expect(opened).toBe(path);
		const later = (await load(event(row.consentCode, laptop))) as Loaded;
		expect(later.answers.map((one) => one.name)).toEqual(['Ada']);
		await actions.withdraw!(
			event(row.consentCode, laptop, { k: mine!.receipt, request: 'remove_lines' })
		);
		const [consent] = await db()
			.select()
			.from(recordingConsent)
			.where(eq(recordingConsent.recordingId, row.id));
		expect(consent!.withdrawRequest).toBe('remove_lines');
	});

	it('keeps both answers of a phone that is passed round', async () => {
		const row = await recordingRow();
		const phone = jar();
		for (const [name, agreed] of [
			['Ada', 'no'],
			['Bea', 'yes']
		] as const) {
			await redirected(actions.answer!(event(row.consentCode, phone, { name, agreed })));
		}
		const both = (await load(event(row.consentCode, phone))) as Loaded;
		expect(both.answers).toMatchObject([
			{ name: 'Ada', agreed: false },
			{ name: 'Bea', agreed: true }
		]);
	});
});
