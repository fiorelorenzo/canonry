/**
 * Issue #378, decision R3: the two new actions this page grew, run against the real
 * exported `media.setImageStyle`/`loremaster.setNarrationStyle` (same technique as
 * `admin/models/params-merge.test.ts` and `review/[proposal]/review.test.ts`) rather than
 * re-deriving what they do, so a route-wiring regression fails here even though
 * `upsertUniverseImageStyle` itself is unit tested directly in `packages/db/test/
 * media.test.ts`.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, isNull, type Db } from '@canonry/db';
import { imageStyle, universe, universeMember, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UniverseSetupItem } from '#lib/server/universe-setup.ts';
import { load as layoutLoad } from '../+layout.server.js';
import { actions as loremaster, load as loremasterLoad } from './loremaster/+page.server.js';
import { actions as media, load as mediaLoad } from './media/+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
// `#lib/server/db.ts`'s `db()` singleton, which the actions under test call, reads
// `env.DATABASE_URL` with no fallback of its own - same convention as every other
// integration test in this file's own directory tree.
process.env.DATABASE_URL ??= DATABASE_URL;

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

/** Typed by the action it is handed to: each section has its own event type. */
function postEvent<T>(universeSlug: string, locals: App.Locals, fields: Record<string, string>): T {
	const formData = new FormData();
	for (const [key, value] of Object.entries(fields)) formData.set(key, value);
	return {
		params: { universe: universeSlug },
		locals,
		request: new Request('http://localhost/w/x/settings', { method: 'POST', body: formData })
	} as unknown as T;
}

describe('/w/[universe]/settings actions (issue #378, decision R3)', () => {
	let db: Db;

	beforeAll(() => {
		db = createDb(DATABASE_URL, { max: 3 });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function fixture(role: 'owner' | 'viewer' = 'owner') {
		const owner = await db
			.insert(user)
			.values({
				id: unique('settings-user'),
				name: 'Settings Owner',
				email: `${unique('s')}@canonry.invalid`
			})
			.returning();
		const ownerRow = owner[0];
		if (!ownerRow) throw new Error('user insert returned no row');

		const [world] = await db
			.insert(universe)
			.values({
				name: 'Settings World',
				slug: unique('settings-world'),
				ownerUserId: ownerRow.id,
				kind: 'homebrew'
			})
			.returning();
		if (!world) throw new Error('universe insert returned no row');

		let actingUser = ownerRow;
		if (role === 'viewer') {
			const viewer = await db
				.insert(user)
				.values({
					id: unique('settings-viewer'),
					name: 'Settings Viewer',
					email: `${unique('v')}@canonry.invalid`
				})
				.returning();
			const viewerRow = viewer[0];
			if (!viewerRow) throw new Error('user insert returned no row');
			await db
				.insert(universeMember)
				.values({ universeId: world.id, userId: viewerRow.id, role: 'viewer' });
			actingUser = viewerRow;
		}

		const locals = {
			user: { id: actingUser.id, name: actingUser.name, email: actingUser.email },
			locale: 'en'
		} as App.Locals;
		return { world, locals };
	}

	it('setImageStyle inserts one image_style row and points universe.image_style_id at it', async () => {
		const { world, locals } = await fixture();

		const result = await media.setImageStyle(
			postEvent(world.slug, locals, {
				name: 'Woodcut',
				promptModifier: 'monochrome woodcut, heavy crosshatching'
			})
		);
		expect(result).toMatchObject({
			imageStyleName: 'Woodcut',
			imageStyleModifier: 'monochrome woodcut, heavy crosshatching'
		});

		const [row] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(row?.imageStyleId).toBeTruthy();

		const styleRows = await db.select().from(imageStyle).where(eq(imageStyle.universeId, world.id));
		expect(styleRows).toHaveLength(1);
		expect(styleRows[0]).toMatchObject({
			id: row?.imageStyleId,
			name: 'Woodcut',
			promptModifier: 'monochrome woodcut, heavy crosshatching'
		});
	});

	it('a second save updates the same image_style row in place rather than accumulating a second one', async () => {
		const { world, locals } = await fixture();

		await media.setImageStyle(
			postEvent(world.slug, locals, { name: 'Woodcut', promptModifier: 'monochrome woodcut' })
		);
		const [firstRow] = await db.select().from(universe).where(eq(universe.id, world.id));
		const firstStyleId = firstRow?.imageStyleId;

		await media.setImageStyle(
			postEvent(world.slug, locals, {
				name: 'Ink wash',
				promptModifier: 'loose ink wash, visible brush strokes'
			})
		);
		const [secondRow] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(secondRow?.imageStyleId).toBe(firstStyleId);

		const styleRows = await db.select().from(imageStyle).where(eq(imageStyle.universeId, world.id));
		expect(styleRows).toHaveLength(1);
		expect(styleRows[0]).toMatchObject({
			name: 'Ink wash',
			promptModifier: 'loose ink wash, visible brush strokes'
		});
	});

	it('setImageStyle rejects an empty name without writing anything', async () => {
		const { world, locals } = await fixture();

		const result = await media.setImageStyle(
			postEvent(world.slug, locals, { name: '  ', promptModifier: 'anything' })
		);
		expect(result).toMatchObject({ status: 400 });

		const [row] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(row?.imageStyleId).toBeNull();
	});

	it('a viewer cannot set the image style', async () => {
		const { world, locals } = await fixture('viewer');

		await expect(
			media.setImageStyle(
				postEvent(world.slug, locals, { name: 'Woodcut', promptModifier: 'monochrome woodcut' })
			)
		).rejects.toMatchObject({ status: 403 });
	});

	// Issue #407, decision S2.
	it('selectImageStylePreset points the universe at a shipped preset without writing a new row', async () => {
		const { world, locals } = await fixture();
		const [preset] = await db
			.select({ id: imageStyle.id })
			.from(imageStyle)
			.where(isNull(imageStyle.universeId))
			.limit(1);
		if (!preset) throw new Error('no seeded preset to test against');

		const result = await media.selectImageStylePreset(
			postEvent(world.slug, locals, { presetId: preset.id })
		);
		expect(result).toMatchObject({ selectedPresetId: preset.id });

		const [row] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(row?.imageStyleId).toBe(preset.id);

		// No universe-owned row was ever created - the universe only ever points at the
		// preset itself.
		const ownRows = await db.select().from(imageStyle).where(eq(imageStyle.universeId, world.id));
		expect(ownRows).toHaveLength(0);
	});

	it('selectImageStylePreset rejects an id that is not a real preset', async () => {
		const { world, locals } = await fixture();

		const result = await media.selectImageStylePreset(
			postEvent(world.slug, locals, { presetId: randomUUID() })
		);
		expect(result).toMatchObject({ status: 400 });

		const [row] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(row?.imageStyleId).toBeNull();
	});

	it('a viewer cannot pick a preset', async () => {
		const { world, locals } = await fixture('viewer');
		const [preset] = await db
			.select({ id: imageStyle.id })
			.from(imageStyle)
			.where(isNull(imageStyle.universeId))
			.limit(1);
		if (!preset) throw new Error('no seeded preset to test against');

		await expect(
			media.selectImageStylePreset(postEvent(world.slug, locals, { presetId: preset.id }))
		).rejects.toMatchObject({ status: 403 });
	});

	it('picking a preset does not disturb an existing custom style row, and saving custom afterward never edits the preset', async () => {
		const { world, locals } = await fixture();
		await media.setImageStyle(
			postEvent(world.slug, locals, { name: 'My Style', promptModifier: 'my own look' })
		);
		const [customRow] = await db
			.select()
			.from(imageStyle)
			.where(eq(imageStyle.universeId, world.id));
		if (!customRow) throw new Error('custom row was not created');

		const [preset] = await db
			.select({
				id: imageStyle.id,
				name: imageStyle.name,
				promptModifier: imageStyle.promptModifier
			})
			.from(imageStyle)
			.where(isNull(imageStyle.universeId))
			.limit(1);
		if (!preset) throw new Error('no seeded preset to test against');

		await media.selectImageStylePreset(postEvent(world.slug, locals, { presetId: preset.id }));

		// The universe now points at the preset, and the GM's own row survived untouched.
		const [row] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(row?.imageStyleId).toBe(preset.id);
		const [customAfter] = await db.select().from(imageStyle).where(eq(imageStyle.id, customRow.id));
		expect(customAfter).toMatchObject({ name: 'My Style', promptModifier: 'my own look' });

		// Saving the custom card again switches back to it, and the preset itself is
		// still exactly what it was.
		await media.setImageStyle(
			postEvent(world.slug, locals, {
				name: 'My Style Revised',
				promptModifier: 'my own look, revised'
			})
		);
		const [rowAfter] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(rowAfter?.imageStyleId).toBe(customRow.id);
		const [presetAfter] = await db.select().from(imageStyle).where(eq(imageStyle.id, preset.id));
		expect(presetAfter).toMatchObject({ name: preset.name, promptModifier: preset.promptModifier });
	});

	it('setNarrationStyle inserts one narration_style row and points universe.narration_style_id at it', async () => {
		const { world, locals } = await fixture();

		const voice = 'Wry, understated, never more than a sentence at a time.';
		const result = await loremaster.setNarrationStyle(
			postEvent(world.slug, locals, { name: 'Custom', promptClause: voice })
		);
		expect(result).toEqual({ narrationStyleName: 'Custom', narrationStylePromptClause: voice });

		const [row] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(row?.narrationStyleId).toBeTruthy();
	});

	it('setNarrationStyle rejects an empty prompt clause without writing anything', async () => {
		const { world, locals } = await fixture();

		const result = await loremaster.setNarrationStyle(
			postEvent(world.slug, locals, { name: 'Custom', promptClause: '  ' })
		);
		expect(result).toMatchObject({ status: 400 });

		const [row] = await db.select().from(universe).where(eq(universe.id, world.id));
		expect(row?.narrationStyleId).toBeNull();
	});

	it('a viewer cannot set the Loremaster voice', async () => {
		const { world, locals } = await fixture('viewer');

		await expect(
			loremaster.setNarrationStyle(
				postEvent(world.slug, locals, { name: 'Custom', promptClause: 'anything' })
			)
		).rejects.toMatchObject({ status: 403 });
	});
});

// Issue #406 (S1, DECISIONS.md "Round fourteen"), issue #794 (DECISIONS.md "Round
// twenty-one"): `setupItems` no longer feeds a checklist card - `+page.svelte` turns the
// same payload into a mark on whichever group's own `h2` owns the unset item, first on
// the rail's matching row (S1) and now, with the rail gone, directly on the heading. The
// payload's own contract (ids, `done`, what counts as unset) is unchanged either way, so
// these assertions stay put.
describe('/w/[universe]/settings load: setupItems (issue #379 R4, issue #406 S1)', () => {
	let db: Db;

	beforeAll(() => {
		db = createDb(DATABASE_URL, { max: 3 });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function fixture() {
		const [owner] = await db
			.insert(user)
			.values({
				id: unique('checklist-user'),
				name: 'Checklist Owner',
				email: `${unique('c')}@canonry.invalid`
			})
			.returning();
		if (!owner) throw new Error('user insert returned no row');

		const [world] = await db
			.insert(universe)
			.values({
				name: 'Checklist World',
				slug: unique('checklist-world'),
				ownerUserId: owner.id,
				kind: 'homebrew'
			})
			.returning();
		if (!world) throw new Error('universe insert returned no row');

		const locals = {
			user: { id: owner.id, name: owner.name, email: owner.email },
			locale: 'en'
		} as App.Locals;
		return { world, locals };
	}

	// Same technique as `p/leak.test.ts`'s own `loadUniverseLayout` helper: calling a
	// generated `PageServerLoad` directly infers a `void | (...)` union, since the
	// type accounts for a route that never returns - cast to the one field this file
	// reads instead of fighting that inference.
	async function loadFor(
		slug: string,
		locals: App.Locals
	): Promise<{ setupItems: UniverseSetupItem[] }> {
		const result = await layoutLoad({ params: { universe: slug }, locals } as Parameters<
			typeof layoutLoad
		>[0]);
		return result as { setupItems: UniverseSetupItem[] };
	}

	it('lists both items unset for a freshly created universe', async () => {
		const { world, locals } = await fixture();
		const data = await loadFor(world.slug, locals);
		expect(data.setupItems).toEqual([
			{ id: 'imageStyle', done: false },
			{ id: 'loremasterVoice', done: false }
		]);
	});

	it('drops an item once its action saves it, in the same load a page after the redirect would run', async () => {
		const { world, locals } = await fixture();

		await media.setImageStyle(
			postEvent(world.slug, locals, { name: 'Woodcut', promptModifier: 'monochrome woodcut' })
		);
		await loremaster.setNarrationStyle(
			postEvent(world.slug, locals, { name: 'Custom', promptClause: 'Wry, understated.' })
		);

		const data = await loadFor(world.slug, locals);
		expect(data.setupItems.every((item) => item.done)).toBe(true);
	});
});

// Issue #407, decision S2: the picker's own load fields.
describe('/w/[universe]/settings load: image style picker (issue #407, decision S2)', () => {
	let db: Db;

	beforeAll(() => {
		db = createDb(DATABASE_URL, { max: 3 });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function fixture() {
		const [owner] = await db
			.insert(user)
			.values({
				id: unique('picker-user'),
				name: 'Picker Owner',
				email: `${unique('p')}@canonry.invalid`
			})
			.returning();
		if (!owner) throw new Error('user insert returned no row');

		const [world] = await db
			.insert(universe)
			.values({
				name: 'Picker World',
				slug: unique('picker-world'),
				ownerUserId: owner.id,
				kind: 'homebrew'
			})
			.returning();
		if (!world) throw new Error('universe insert returned no row');

		const locals = {
			user: { id: owner.id, name: owner.name, email: owner.email },
			locale: 'en'
		} as App.Locals;
		return { world, locals };
	}

	async function loadFor(
		slug: string,
		locals: App.Locals
	): Promise<{
		imageStylePresets: Array<{ id: string; slug: string; name: string }>;
		currentImageStyleId: string | null;
		imageStyleName: string;
		imageStyleModifier: string;
	}> {
		const result = await mediaLoad({ params: { universe: slug }, locals } as Parameters<
			typeof mediaLoad
		>[0]);
		return result as {
			imageStylePresets: Array<{ id: string; slug: string; name: string }>;
			currentImageStyleId: string | null;
			imageStyleName: string;
			imageStyleModifier: string;
		};
	}

	it('lists the six shipped presets and no current selection for a freshly created universe', async () => {
		const { world, locals } = await fixture();
		const data = await loadFor(world.slug, locals);
		expect(data.imageStylePresets.length).toBeGreaterThanOrEqual(6);
		expect(data.imageStylePresets.some((p) => p.slug === 'ink-wash')).toBe(true);
		expect(data.currentImageStyleId).toBeNull();
		expect(data.imageStyleName).toBe('');
	});

	it('after picking a preset, currentImageStyleId matches it and the custom form stays blank', async () => {
		const { world, locals } = await fixture();
		const [preset] = await db
			.select({ id: imageStyle.id })
			.from(imageStyle)
			.where(isNull(imageStyle.universeId))
			.limit(1);
		if (!preset) throw new Error('no seeded preset to test against');

		await media.selectImageStylePreset(postEvent(world.slug, locals, { presetId: preset.id }));

		const data = await loadFor(world.slug, locals);
		expect(data.currentImageStyleId).toBe(preset.id);
		// The custom card's own form never prefills from a preset - it has nothing of
		// its own to show until the GM saves one.
		expect(data.imageStyleName).toBe('');
		expect(data.imageStyleModifier).toBe('');
	});
});

// Issue #796: the narration picker's example sentence used to be always English, even
// when the load already threaded `locals.locale` into `listNarrationStylePresets` for
// name/description. This is the route-level half of `packages/db/test/narration.test.ts`'s
// own coverage of the coalesce itself - proof that this page's `load` actually passes the
// signed-in reader's locale through, not just that the query knows what to do with one.
describe('/w/[universe]/settings load: narration style picker (issue #796)', () => {
	let db: Db;

	beforeAll(() => {
		db = createDb(DATABASE_URL, { max: 3 });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function fixture(locale: 'en' | 'it') {
		const [owner] = await db
			.insert(user)
			.values({
				id: unique('narration-user'),
				name: 'Narration Owner',
				email: `${unique('n')}@canonry.invalid`
			})
			.returning();
		if (!owner) throw new Error('user insert returned no row');

		const [world] = await db
			.insert(universe)
			.values({
				name: 'Narration World',
				slug: unique('narration-world'),
				ownerUserId: owner.id,
				kind: 'homebrew'
			})
			.returning();
		if (!world) throw new Error('universe insert returned no row');

		const locals = {
			user: { id: owner.id, name: owner.name, email: owner.email },
			locale
		} as App.Locals;
		return { world, locals };
	}

	async function loadFor(
		slug: string,
		locals: App.Locals
	): Promise<{
		narrationStylePresets: Array<{ slug: string; exampleSentence: string }>;
	}> {
		const result = await loremasterLoad({ params: { universe: slug }, locals } as Parameters<
			typeof loremasterLoad
		>[0]);
		return result as {
			narrationStylePresets: Array<{ slug: string; exampleSentence: string }>;
		};
	}

	it("reads the signed-in reader's own locale into the example sentence, in English by default", async () => {
		const { world, locals } = await fixture('en');
		const data = await loadFor(world.slug, locals);
		const warm = data.narrationStylePresets.find((p) => p.slug === 'warm-companion');
		expect(warm?.exampleSentence).toBe(
			"Aldric's not proud of it, but the watch let him go clean - no hard feelings, and he still buys the first round at the Gilded Rat."
		);
	});

	it('reads the Italian translation for a reader whose locale is Italian', async () => {
		const { world, locals } = await fixture('it');
		const data = await loadFor(world.slug, locals);
		const warm = data.narrationStylePresets.find((p) => p.slug === 'warm-companion');
		expect(warm?.exampleSentence).toContain('Ratto Dorato');
		expect(warm?.exampleSentence).not.toContain('Gilded Rat');
	});
});
