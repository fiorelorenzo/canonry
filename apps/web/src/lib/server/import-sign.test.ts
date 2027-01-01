/**
 * LOR-2259: the sign of an import, read on every page of its world: how far a running one has
 * got, counted in the database so that a job's checkpoint never travels with a page.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from '@canonry/db';
import { importJob, universe, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { importSign } from './import-sign.ts';
import { createOwnDatabase } from '../../test-own-database.ts';

describe('the sign of an import', () => {
	let db: Db;
	let dropDatabase: () => Promise<void>;
	let universeId: string;

	beforeAll(async () => {
		({ db, drop: dropDatabase } = await createOwnDatabase('importsign'));
		const userId = `sign-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Fen', slug: `fen-${userId}`, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		await db.insert(importJob).values({
			universeId,
			createdBy: userId,
			sourceType: 'generic',
			playbook: 'generic',
			playbookVersion: 1,
			artefactPath: '/tmp/x',
			artefactSha256: 'x',
			documentCount: 4,
			status: 'running',
			checkpoint: {
				documents: {
					a: { status: 'finished' },
					b: { status: 'skipped_unchanged' },
					c: { status: 'stopped_at_ceiling' }
				}
			}
		});
	}, 120_000);

	afterAll(async () => {
		await dropDatabase();
	});

	it('counts the pages read without reading the checkpoint out', async () => {
		const select = vi.spyOn(db, 'select');

		expect(await importSign(db, universeId, undefined)).toMatchObject({
			state: 'running',
			read: 2,
			total: 4
		});

		const asked = select.mock.calls.flatMap(([fields]) => Object.values(fields ?? {}));
		expect(asked.length).toBeGreaterThan(0);
		expect(asked).not.toContain(importJob.checkpoint);
		select.mockRestore();
	});
});
