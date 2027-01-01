/** LOR-1603: renaming one world keeps its address; deleting it takes it, its files and no other. */
import { randomUUID } from 'node:crypto';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
	closeDb,
	createDb,
	eq,
	othersBuildOnWorldsOf,
	UniverseHasDerivedWorldsError,
	type Db
} from '@canonry/db';
import { importJob, universe, universeMember, user } from '@canonry/db/schema';
import { readMediaRoot } from '@canonry/media';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '#lib/server/runtime-env.ts';
import { deleteWorld, deleteWorldsOf } from '#lib/server/world-deletion.ts';
import { actions as general } from './+page.server.js';
import { actions as deletion } from './delete/+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('renaming and deleting a world from its settings', () => {
	let db: Db;

	beforeAll(() => {
		db = createDb(DATABASE_URL, { max: 3 });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function person() {
		const id = unique('life');
		await db.insert(user).values({ id, name: 'Keeper', email: `${id}@canonry.invalid` });
		return id;
	}

	async function world(ownerUserId: string, name: string) {
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId, name, slug: unique('life-world'), kind: 'homebrew' })
			.returning();
		return row!;
	}

	/** Typed by the action it is handed to: each section has its own event type. */
	function event<T>(slug: string, userId: string, fields: Record<string, string>): T {
		const form = new FormData();
		for (const [key, value] of Object.entries(fields)) form.set(key, value);
		return {
			params: { universe: slug },
			locals: { user: { id: userId }, locale: 'en' },
			request: new Request('http://localhost/', { method: 'POST', body: form })
		} as unknown as T;
	}

	const exists = (file: string) =>
		access(file).then(
			() => true,
			() => false
		);
	const rowOf = async (id: string) =>
		(await db.select().from(universe).where(eq(universe.id, id)))[0];

	it('renames the world and keeps its address, for its owner only', async () => {
		const owner = await person();
		const u = await world(owner, 'Valdoria');
		const editor = await person();
		await db.insert(universeMember).values({ universeId: u.id, userId: editor, role: 'editor' });

		expect(await general.rename(event(u.slug, editor, { name: 'Mine now' }))).toMatchObject({
			status: 403
		});
		expect(await general.rename(event(u.slug, owner, { name: '  ' }))).toMatchObject({
			status: 400
		});
		expect(await general.rename(event(u.slug, owner, { name: ' The Reach ' }))).toEqual({
			renamed: true
		});
		expect(await rowOf(u.id)).toMatchObject({ name: 'The Reach', slug: u.slug });
	});

	it('deletes nothing until the owner types the name, then that world and its files', async () => {
		const owner = await person();
		const gone = await world(owner, 'Gone');
		const kept = await world(owner, 'Kept');
		const files = [gone, kept].map((w) => path.join(readMediaRoot(env), w.id, 'image'));
		for (const folder of files) {
			await mkdir(folder, { recursive: true });
			await writeFile(path.join(folder, 'a.png'), 'x');
		}

		const stranger = await person();
		await db
			.insert(universeMember)
			.values({ universeId: gone.id, userId: stranger, role: 'owner' });
		expect(await deletion.delete(event(gone.slug, stranger, { name: 'Gone' }))).toMatchObject({
			status: 403
		});
		expect(await deletion.delete(event(gone.slug, owner, { name: 'Gon' }))).toMatchObject({
			status: 400
		});
		expect(await rowOf(gone.id)).toBeDefined();

		// The name is checked, not its capitals.
		await expect(deletion.delete(event(gone.slug, owner, { name: 'gone' }))).rejects.toMatchObject({
			status: 303,
			location: '/'
		});
		expect(await rowOf(gone.id)).toBeUndefined();
		expect(await rowOf(kept.id)).toBeDefined();
		expect(await exists(files[0]!)).toBe(false);
		expect(await exists(files[1]!)).toBe(true);
	});

	it('takes every world of an account that goes, with its files, and no one else’s', async () => {
		const [owner, other] = [await person(), await person()];
		const base = await world(owner, 'Base');
		const [onTop] = await db
			.insert(universe)
			.values({
				ownerUserId: owner,
				name: 'On top',
				slug: unique('life-world'),
				kind: 'derived',
				baseUniverseId: base.id
			})
			.returning();
		const others = await world(other, 'Theirs');
		const files = [base, onTop!, others].map((w) => path.join(readMediaRoot(env), w.id, 'image'));
		for (const folder of files) {
			await mkdir(folder, { recursive: true });
			await writeFile(path.join(folder, 'a.png'), 'x');
		}

		expect(await othersBuildOnWorldsOf(db, owner)).toBe(false);
		await deleteWorldsOf(db, owner);

		expect(await rowOf(base.id)).toBeUndefined();
		expect(await rowOf(onTop!.id)).toBeUndefined();
		expect(await rowOf(others.id)).toBeDefined();
		expect(await Promise.all(files.map(exists))).toEqual([false, false, true]);
	});

	it('sees when somebody else’s world is built on one of an account’s', async () => {
		const [owner, other] = [await person(), await person()];
		const base = await world(owner, 'Base');
		await db.insert(universe).values({
			ownerUserId: other,
			name: 'On top',
			slug: unique('life-world'),
			kind: 'derived',
			baseUniverseId: base.id
		});

		expect(await othersBuildOnWorldsOf(db, owner)).toBe(true);
		expect(await othersBuildOnWorldsOf(db, other)).toBe(false);
	});

	it('will not delete a world others are built on', async () => {
		const owner = await person();
		const base = await world(owner, 'Base');
		await db.insert(universe).values({
			ownerUserId: owner,
			name: 'On top',
			slug: unique('life-world'),
			kind: 'derived',
			baseUniverseId: base.id
		});

		expect(await deletion.delete(event(base.slug, owner, { name: 'Base' }))).toMatchObject({
			status: 409
		});
		expect(await rowOf(base.id)).toBeDefined();
	});

	it('leaves the imports of a world it will not delete running', async () => {
		const owner = await person();
		const base = await world(owner, 'Base');
		await db.insert(universe).values({
			ownerUserId: owner,
			name: 'On top',
			slug: unique('life-world'),
			kind: 'derived',
			baseUniverseId: base.id
		});
		const [job] = await db
			.insert(importJob)
			.values({
				universeId: base.id,
				createdBy: owner,
				sourceType: 'generic',
				playbook: 'generic',
				playbookVersion: 1,
				artefactPath: unique('/imports/running'),
				artefactSha256: unique('sha'),
				status: 'running'
			})
			.returning();

		// The page's own check is earlier: this is the derived world that appears after it.
		await expect(deleteWorld(db, base.id)).rejects.toThrow(UniverseHasDerivedWorldsError);

		const [after] = await db.select().from(importJob).where(eq(importJob.id, job!.id));
		expect(after?.status).toBe('running');
	});
});
