/**
 * The calls the pictures page makes (LOR-2265), against the real routes, Postgres and file
 * storage; only the picture model and the embedding are fakes. What is held: a picture drawn
 * and not kept waits on its entry and on no other, reaches players only once attached, and the
 * GM's words replace the entry's text.
 */
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { closeDb, createDb, eq, picturesForEntry, sql, type Db } from '@canonry/db';
import {
	entity,
	imageModelConfig,
	revealedEntry,
	revelation,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { FakeEmbeddingProvider, FakeImageProvider } from '@canonry/media';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Media from '#lib/server/media.ts';
import { DELETE } from './[id]/+server.js';
import { POST as attachPOST } from './attach/+server.js';
import { POST as coverPOST } from './cover/+server.js';
import { POST as publishPOST } from './publish/+server.js';
import { POST as generatePOST } from './generate/+server.js';
import { POST as retouchPOST } from './retouch/+server.js';
import { load } from './+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const images = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock('#lib/server/media.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof Media>();
	return {
		...actual,
		imageProvider: () => images.current,
		embeddingProviderFor: () => new FakeEmbeddingProvider(),
		similarityDeps: async () => {
			const { db } = await import('#lib/server/db.ts');
			return { db: db(), model: 'fake/trigram', vectorSize: 256 };
		}
	};
});

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('the pictures of an entry (LOR-2265)', { timeout: 60_000 }, () => {
	let db: Db;
	let userId: string;
	let universeId: string;
	const slug = unique('studio-world');
	const entries = { aldric: unique('aldric'), other: unique('other'), twin: unique('twin') };
	const ids: Record<string, string> = {};
	const provider = new FakeImageProvider();
	images.current = provider;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		await db.execute(sql`select pg_advisory_lock(hashtext('image_model_config'), 0)`);
		await db.delete(imageModelConfig);
		await db.insert(imageModelConfig).values(
			(['portrait', 'scene'] as const).map((feature) => ({
				feature,
				provider: 'meta',
				modelId: 'canonry-web-test-studio',
				active: true,
				params: { pricePerImage: 0.01, currency: 'USD', aspectRatio: '3:4' }
			}))
		);
		userId = unique('studio-owner');
		await db.insert(user).values({ id: userId, name: 'Owner', email: `${userId}@example.test` });
		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Studio',
				slug,
				kind: 'homebrew',
				imageStyleDeclined: true
			})
			.returning();
		universeId = world!.id;
		await db.insert(universeMember).values({ universeId, userId, role: 'owner' });
		for (const [key, entrySlug] of Object.entries(entries)) {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					// The twin shares a name, so the same words make the same prompt.
					name: key === 'twin' ? 'aldric' : key,
					slug: entrySlug,
					body: 'A dismissed captain.'
				})
				.returning();
			ids[key] = row!.id;
		}
	}, 120_000);

	afterAll(async () => {
		await rm(path.join(process.cwd(), '.data', 'media', universeId), {
			recursive: true,
			force: true
		});
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await db.delete(imageModelConfig);
		await db.execute(sql`select pg_advisory_unlock(hashtext('image_model_config'), 0)`);
		await closeDb(db);
	});

	function event<T>(entry: keyof typeof entries, body?: object, id?: string): T {
		return {
			request: new Request('http://localhost/x', {
				method: 'POST',
				...(body ? { body: JSON.stringify(body) } : {})
			}),
			params: { universe: slug, slug: entries[entry], ...(id ? { id } : {}) },
			locals: { user: { id: userId }, locale: 'en' }
		} as T;
	}

	const draw = async (body: object = {}) => {
		const res = await generatePOST(
			event<Parameters<typeof generatePOST>[0]>('aldric', { feature: 'portrait', ...body })
		);
		return ((await res.json()) as { asset: { id: string } }).asset.id;
	};

	const status = async (call: () => unknown) => {
		try {
			await call();
		} catch (err) {
			if (isHttpError(err)) return err.status;
			throw err;
		}
		return 200;
	};

	const row = async (entry: keyof typeof entries) => picturesForEntry(db, ids[entry]!);

	it('keeps a drawn and a retouched picture on their entry until kept', async () => {
		const first = await draw({
			words: 'A captain at the harbour.\n\n:::secret\nHe is the spy.\n:::'
		});
		expect(provider.calls.at(-1)?.prompt).toContain('A captain at the harbour.');
		expect(provider.calls.at(-1)?.prompt).not.toContain('spy');

		const res = await retouchPOST(
			event<Parameters<typeof retouchPOST>[0]>('aldric', {
				assetId: first,
				instruction: 'At night'
			})
		);
		const second = ((await res.json()) as { asset: { id: string } }).asset.id;

		expect((await row('aldric')).map((a) => [a.id, a.entityId, a.parentId, a.instruction])).toEqual(
			[
				[first, null, null, null],
				[second, null, first, 'At night']
			]
		);
		expect(await row('other')).toEqual([]);

		const page = (await load(event<Parameters<typeof load>[0]>('aldric'))) as {
			versions: { id: string; attached: boolean }[];
			look: string;
		};
		expect(page.versions.map((v) => [v.id, v.attached])).toEqual([
			[first, false],
			[second, false]
		]);
		expect(page.look).toBe('A dismissed captain.');
	});

	it('draws another picture when asked for another', async () => {
		const first = await draw({ words: 'Same words' });
		expect(await draw({ words: 'Same words' })).toBe(first);
		expect(await draw({ words: 'Same words', again: true })).not.toBe(first);
	});

	it('lets only its own entry keep or delete a picture that is not kept', async () => {
		const id = await draw({ words: 'Only mine', again: true });
		const attach = (entry: keyof typeof entries) =>
			status(() =>
				attachPOST(event<Parameters<typeof attachPOST>[0]>(entry, { mediaAssetId: id }))
			);
		const remove = (entry: keyof typeof entries) =>
			status(() => DELETE(event<Parameters<typeof DELETE>[0]>(entry, undefined, id)));

		expect(await attach('other')).toBe(404);
		expect(await remove('other')).toBe(404);
		expect(await remove('aldric')).toBe(200);
		expect((await row('aldric')).map((a) => a.id)).not.toContain(id);
	});

	it('refuses words longer than a picture is drawn from', async () => {
		expect(await status(() => draw({ words: 'a'.repeat(601) }))).toBe(400);
	});

	it('never answers an entry with another entry’s picture', async () => {
		const theirs = await draw({ words: 'One and the same', again: true });
		await attachPOST(event<Parameters<typeof attachPOST>[0]>('aldric', { mediaAssetId: theirs }));

		const res = await generatePOST(
			event<Parameters<typeof generatePOST>[0]>('twin', {
				feature: 'portrait',
				words: 'One and the same'
			})
		);
		const { asset } = (await res.json()) as { asset: { id: string } };
		expect(asset.id).not.toBe(theirs);
		expect((await row('twin')).map((a) => a.id)).toEqual([asset.id]);
	});

	it('says while it draws, and no longer once the picture is there', async () => {
		let release!: () => void;
		const held = new Promise<void>((resolve) => (release = resolve));
		const generate = provider.generate.bind(provider);
		const spy = vi.spyOn(provider, 'generate').mockImplementationOnce(async (...args) => {
			await held;
			return generate(...args);
		});
		const drawing = async () =>
			((await load(event<Parameters<typeof load>[0]>('other'))) as { drawing: boolean }).drawing;
		const call = generatePOST(
			event<Parameters<typeof generatePOST>[0]>('other', { feature: 'portrait' })
		);

		await vi.waitFor(() => expect(spy).toHaveBeenCalled());
		expect(await drawing()).toBe(true);
		release();
		await call;
		expect(await drawing()).toBe(false);
		spy.mockRestore();
	});

	it('says who sees a picture, and takes a cover only from the kept ones', async () => {
		const id = await draw({ words: 'For the cover', again: true });
		const cover = () =>
			status(() =>
				coverPOST(event<Parameters<typeof coverPOST>[0]>('aldric', { mediaAssetId: id }))
			);
		const hide = () =>
			status(() =>
				publishPOST(
					event<Parameters<typeof publishPOST>[0]>('aldric', { mediaAssetId: id, gmOnly: true })
				)
			);

		// A draft is nobody's cover and has no audience to change.
		expect(await cover()).toBe(404);
		expect(await hide()).toBe(404);

		await attachPOST(event<Parameters<typeof attachPOST>[0]>('aldric', { mediaAssetId: id }));
		expect(await cover()).toBe(200);
		expect(await hide()).toBe(200);
		const page = (await load(event<Parameters<typeof load>[0]>('aldric'))) as {
			audience: string;
			versions: { id: string; attached: boolean; gmOnly: boolean }[];
			entity: { coverAssetId: string | null };
		};
		expect(page.entity.coverAssetId).toBe(id);
		expect(page.versions.find((v) => v.id === id)).toMatchObject({ attached: true, gmOnly: true });
		expect(page.audience).toBe('unrevealed');
	});

	it('counts a picture added after the reveal out of what players have', async () => {
		const keep = async (words: string) => {
			const id = await draw({ words, again: true });
			await attachPOST(event<Parameters<typeof attachPOST>[0]>('aldric', { mediaAssetId: id }));
			return id;
		};
		const before = await keep('Before the reveal');
		await db
			.insert(revelation)
			.values({ universeId, entityId: ids.aldric!, kind: 'entity', confirmedAt: new Date() });
		await db.insert(revealedEntry).values({
			entityId: ids.aldric!,
			universeId,
			name: 'aldric',
			aliases: [],
			kindKey: 'character',
			rootKindKey: 'character',
			kindTranslations: {},
			body: '',
			links: [],
			imageIds: [before]
		});
		const after = await keep('After the reveal');

		const page = (await load(event<Parameters<typeof load>[0]>('aldric'))) as {
			audience: string;
			versions: { id: string; shown: boolean }[];
		};
		expect(page.audience).toBe('revealed');
		const shown = (id: string) => page.versions.find((v) => v.id === id)?.shown;
		expect(shown(before)).toBe(true);
		expect(shown(after)).toBe(false);
	});
});
