/**
 * LOR-2259: an import stores a picture before the GM has decided anything. One no card may still
 * attach goes after a week; everything an accept or an undo may bring back stays.
 */
import { randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Db } from '@canonry/db';
import { mediaAsset, proposal, universe, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sweepImportPictures } from './stored-uploads.ts';
import { createOwnDatabase } from '../../test-own-database.ts';

const held = vi.hoisted(() => ({ root: '' }));
vi.mock('#lib/server/media.ts', async () => {
	const { FilesystemMediaStorage } = await import('@canonry/media');
	return { mediaStorage: () => new FilesystemMediaStorage(held.root) };
});

const DAY_MS = 24 * 60 * 60_000;

describe('the sweep of pictures no card may still attach', () => {
	let db: Db;
	let dropDatabase: () => Promise<void>;
	let mediaRoot: string;

	beforeAll(async () => {
		({ db, drop: dropDatabase } = await createOwnDatabase('picturesweep'));
		mediaRoot = await mkdtemp(path.join(tmpdir(), 'canonry-sweep-'));
		held.root = mediaRoot;
	}, 120_000);

	afterAll(async () => {
		await dropDatabase();
		await rm(mediaRoot, { recursive: true, force: true });
	});

	it('removes those of rejected and replaced cards after a week, and no other', async () => {
		const userId = `sweep-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Fen', slug: `fen-${userId}`, kind: 'homebrew' })
			.returning();
		const universeId = world!.id;
		const old = new Date(Date.now() - 30 * DAY_MS);
		const names = new Map<string, string>();
		async function stored(name: string, folder = 'imported', createdAt = old) {
			const file = path.join(universeId, folder, `${name}.png`);
			await mkdir(path.join(mediaRoot, universeId, folder), { recursive: true });
			await writeFile(path.join(mediaRoot, file), name);
			const [row] = await db
				.insert(mediaAsset)
				.values({ universeId, kind: 'image', path: file, mimeType: 'image/png', createdAt })
				.returning();
			names.set(row!.id, name);
			return row!.id;
		}
		async function card(
			outcome: 'pending' | 'accepted' | 'rejected' | 'superseded',
			assetId: string,
			decidedAt: Date | null
		) {
			await db.insert(proposal).values({
				universeId,
				trigger: 'import',
				kind: 'create',
				patch: { name: 'x', pictures: [{ assetId, path: 'x.png' }] },
				outcome,
				decidedAt
			});
		}
		await card('pending', await stored('waiting'), null);
		await card('accepted', await stored('left-off-an-accepted-card'), old);
		await card('rejected', await stored('rejected-yesterday'), new Date(Date.now() - DAY_MS));
		await card('rejected', await stored('rejected-long-ago'), old);
		await card('superseded', await stored('superseded-long-ago'), old);
		await stored('of-a-card-replaced');
		await stored('stored-just-now', 'imported', new Date());
		await stored('not-from-an-import', 'uploaded');

		await sweepImportPictures(db);

		const left = (await db.select({ id: mediaAsset.id }).from(mediaAsset)).map((row) =>
			names.get(row.id)
		);
		expect(left.sort()).toEqual([
			'left-off-an-accepted-card',
			'not-from-an-import',
			'rejected-yesterday',
			'stored-just-now',
			'waiting'
		]);
		const held = (name: string) =>
			access(path.join(mediaRoot, universeId, 'imported', `${name}.png`)).then(
				() => true,
				() => false
			);
		expect(await held('rejected-long-ago')).toBe(false);
		expect(await held('waiting')).toBe(true);
	});
});
