import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { importJob, universe, user } from '@canonry/db/schema';
import type { ImportJobStatus } from '@canonry/db/schema';

const env = vi.hoisted(() => ({ IMPORT_ROOT: '' }));
vi.mock('#lib/server/runtime-env.ts', () => ({ env }));

const { sweepStoredUploads } = await import('./stored-uploads.ts');

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
const DAY_MS = 24 * 60 * 60 * 1000;

let db: Db;
const ownerId = `uploads-${randomUUID()}`;
let universeId: string;

beforeAll(async () => {
	db = createDb(DATABASE_URL);
	env.IMPORT_ROOT = await mkdtemp(path.join(tmpdir(), 'stored-uploads-'));
	await db.insert(user).values({ id: ownerId, name: 'GM', email: `${ownerId}@canonry.invalid` });
	const [row] = await db
		.insert(universe)
		.values({ name: 'Uploads', slug: ownerId, ownerUserId: ownerId, kind: 'homebrew' })
		.returning();
	universeId = row!.id;
});

afterAll(async () => {
	await db.delete(universe).where(eq(universe.id, universeId));
	await db.delete(user).where(eq(user.id, ownerId));
	await closeDb(db);
	await rm(env.IMPORT_ROOT, { recursive: true, force: true });
});

/** A stored upload written `ageDays` ago, with a job on it for each `[status, endedDaysAgo]`. */
async function stored(ageDays: number, ...jobs: Array<[ImportJobStatus, number | null]>) {
	const id = randomUUID();
	const when = new Date(Date.now() - ageDays * DAY_MS);
	for (const suffix of ['upload', 'name', 'owner']) {
		const file = path.join(env.IMPORT_ROOT, `${id}.${suffix}`);
		await writeFile(file, 'x');
		await utimes(file, when, when);
	}
	for (const [status, endedDaysAgo] of jobs) {
		await db.insert(importJob).values({
			universeId,
			createdBy: ownerId,
			sourceType: 'obsidian',
			playbook: 'obsidian',
			playbookVersion: 1,
			artefactPath: path.join(env.IMPORT_ROOT, `${id}.upload`),
			artefactSha256: id,
			status,
			finishedAt: endedDaysAgo === null ? null : new Date(Date.now() - endedDaysAgo * DAY_MS)
		});
	}
	return id;
}

async function idsOnDisk() {
	const names = await readdir(env.IMPORT_ROOT);
	return new Set(names.map((name) => name.split('.')[0]));
}

describe('sweepStoredUploads (LOR-1702)', () => {
	it('keeps what a job or an open preview still needs, and deletes the rest', async () => {
		const kept = [
			await stored(0),
			await stored(30, ['queued', null]),
			await stored(30, ['running', null]),
			await stored(30, ['stopped_at_ceiling', 20]),
			await stored(30, ['finished', 6]),
			await stored(30, ['failed', 20], ['running', null])
		];
		const gone = [
			await stored(2),
			await stored(30, ['finished', 8]),
			await stored(30, ['failed', 8]),
			await stored(30, ['cancelled', 8])
		];
		await writeFile(path.join(env.IMPORT_ROOT, 'notes.txt'), 'not an upload');

		expect(await sweepStoredUploads(db)).toBe(gone.length * 3);

		expect(await idsOnDisk()).toEqual(new Set([...kept, 'notes']));
	});

	it('goes on past a file that vanished after the listing', async () => {
		// A link to nothing is listed and cannot be looked at, as a file just removed.
		await symlink('/nowhere', path.join(env.IMPORT_ROOT, `${randomUUID()}.upload`));
		const old = await stored(30);

		expect(await sweepStoredUploads(db)).toBe(3);
		expect(await idsOnDisk()).not.toContain(old);
	});

	it('does nothing before the first upload has created the folder', async () => {
		const root = env.IMPORT_ROOT;
		env.IMPORT_ROOT = path.join(root, 'absent');
		try {
			expect(await sweepStoredUploads(db)).toBe(0);
		} finally {
			env.IMPORT_ROOT = root;
		}
	});
});
