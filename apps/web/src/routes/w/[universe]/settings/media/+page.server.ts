/**
 * The Images and sounds section of the world's settings: the style a new image starts from
 * (#378 R3, #407 S2).
 */
import { fail } from '@sveltejs/kit';
import {
	eq,
	ImageStylePresetNotFoundError,
	listImageStylePresets,
	selectUniverseImageStylePreset,
	upsertUniverseImageStyle
} from '@canonry/db';
import { imageStyle } from '@canonry/db/schema';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { requireMember } from '../access.ts';
import type { Actions, PageServerLoad } from './$types';
import { overLimit } from '#lib/server/over-limit.ts';
import { MAX_INSTRUCTION_CHARS, MAX_NAME_CHARS } from '#lib/bounds.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe: world } = await requireMember(params, locals);
	const conn = db();
	const [imageStylePresets, ownCustomStyle] = await Promise.all([
		listImageStylePresets(conn, locals.locale),
		// This world's own custom style, found by universe_id rather than by the current pointer,
		// which may name a preset: it only fills the custom card's form.
		conn
			.select({ name: imageStyle.name, promptModifier: imageStyle.promptModifier })
			.from(imageStyle)
			.where(eq(imageStyle.universeId, world.id))
			.limit(1)
			.then(([row]) => row)
	]);
	return {
		imageStylePresets,
		currentImageStyleId: world.imageStyleId,
		imageStyleName: ownCustomStyle?.name ?? '',
		imageStyleModifier: ownCustomStyle?.promptModifier ?? ''
	};
};

export const actions: Actions = {
	// Issue #407, decision S2: points the universe at a shipped preset without ever
	// touching the preset row itself - the "Custom style" card's own submit
	// (setImageStyle below) is the only action that ever writes to image_style.
	selectImageStylePreset: async ({ request, params, locals }) => {
		const access = await requireMember(params, locals);
		const conn = db();

		const tStyle = messages(locals.locale).universe.settings.imageStyle;
		const form = await request.formData();
		const presetId = form.get('presetId');
		if (typeof presetId !== 'string' || presetId.length === 0) {
			return fail(400, { imageStyleError: tStyle.pickError });
		}

		try {
			await selectUniverseImageStylePreset(conn, access.universe.id, presetId);
		} catch (err) {
			if (err instanceof ImageStylePresetNotFoundError) {
				return fail(400, { imageStyleError: tStyle.pickError });
			}
			throw err;
		}
		return { selectedPresetId: presetId };
	},

	// Issue #378, decision R3: one `image_style` row per universe, updated in place -
	// `upsertUniverseImageStyle` finds this universe's own row by `universe_id` (never
	// by `image_style_id`, which might currently point at a preset instead - #407) and
	// updates it, or inserts the first one and points the column at it. `pickStyle`'s
	// cascade (packages/media/src/style.ts) does not change: this only ever writes the
	// universe half of it.
	setImageStyle: async ({ request, params, locals }) => {
		const access = await requireMember(params, locals);
		const conn = db();

		const tStyle = messages(locals.locale).universe.settings.imageStyle;
		const form = await request.formData();
		const name = form.get('name');
		const promptModifier = form.get('promptModifier');
		if (typeof name !== 'string' || name.trim().length === 0) {
			return fail(400, { imageStyleError: tStyle.nameRequiredError });
		}
		if (typeof promptModifier !== 'string' || promptModifier.trim().length === 0) {
			return fail(400, { imageStyleError: tStyle.promptModifierRequiredError });
		}
		const over =
			overLimit(locals.locale, MAX_NAME_CHARS, name) ??
			overLimit(locals.locale, MAX_INSTRUCTION_CHARS, promptModifier);
		if (over) return fail(400, { imageStyleError: over });

		const style = await upsertUniverseImageStyle(conn, {
			universeId: access.universe.id,
			name: name.trim(),
			promptModifier: promptModifier.trim()
		});
		return { imageStyleName: style.name, imageStyleModifier: style.promptModifier };
	}
};
