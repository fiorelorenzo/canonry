import { chmod, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FilesystemMediaStorage } from './storage.js';

const png = (side: number) =>
	sharp({ create: { width: side, height: side, channels: 3, background: '#a33' } })
		.png()
		.toBuffer();

describe('the thumbnail of a stored picture (LOR-2261)', () => {
	let root: string;
	let storage: FilesystemMediaStorage;
	const save = async (bytes: Uint8Array) =>
		(await storage.save({ universeId: 'w', kind: 'image', mimeType: 'image/png', bytes })).path;
	const files = async () => (await readdir(path.join(root, 'w', 'image'))).sort();

	beforeEach(async () => {
		root = await mkdtemp(path.join(tmpdir(), 'thumbs-'));
		storage = new FilesystemMediaStorage(root);
	});
	afterEach(async () => {
		await chmod(path.join(root, 'w', 'image'), 0o755).catch(() => {});
		await rm(root, { recursive: true, force: true });
	});

	it('refuses a picture of too many pixels', async () => {
		const stored = await save(await png(7100));
		await expect(storage.thumbnail(stored)).rejects.toThrow('pixels');
		expect(await files()).toHaveLength(1);
	});

	it('is made once for all who ask at the same time', async () => {
		const stored = await save(await png(400));
		const [first, second] = await Promise.all([
			storage.thumbnail(stored),
			storage.thumbnail(stored)
		]);
		expect(second).toBe(first);
	});

	it('is served when it cannot be kept, leaving no file behind', async () => {
		const stored = await save(await png(400));
		await chmod(path.join(root, 'w', 'image'), 0o555);
		const small = await storage.thumbnail(stored);
		expect((await sharp(small).metadata()).width).toBe(160);
		expect(await files()).toHaveLength(1);
	});
});
