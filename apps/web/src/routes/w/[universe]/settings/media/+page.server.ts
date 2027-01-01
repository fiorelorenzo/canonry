/**
 * The Images and sounds section of the world's settings: the style a new image starts from
 * (#378 R3, #407 S2).
 */
import { fail } from '@sveltejs/kit';
import {
	clearUniverseImageStyle,
	eq,
	ImageStylePresetNotFoundError,
	listImageStylePresets,
	selectUniverseImageStylePreset
} from '@canonry/db';
import { imageStyle } from '@canonry/db/schema';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { requireMember } from '../access.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe: world } = await requireMember(params, locals);
	const conn = db();
	const [imageStylePresets, previous] = await Promise.all([
		listImageStylePresets(conn, locals.locale),
		// A world can still hold a style of its own, from when one could be written: it is
		// shown until another is picked.
		world.imageStyleId
			? conn
					.select({ universeId: imageStyle.universeId, name: imageStyle.name })
					.from(imageStyle)
					.where(eq(imageStyle.id, world.imageStyleId))
					.then(([row]) => row)
			: undefined
	]);
	return {
		imageStylePresets,
		currentImageStyleId: world.imageStyleId,
		imageStyleDeclined: world.imageStyleDeclined,
		previousStyleName: previous?.universeId ? previous.name : null
	};
};

export const actions: Actions = {
	// Issue #407, decision S2: points the universe at a shipped preset without ever
	// touching the preset row itself.
	selectImageStylePreset: async ({ request, params, locals }) => {
		const access = await requireMember(params, locals);
		const conn = db();

		const tStyle = messages(locals.locale).universe.settings.imageStyle;
		const form = await request.formData();
		const presetId = form.get('presetId');
		if (typeof presetId !== 'string') return fail(400, { imageStyleError: tStyle.pickError });
		// The empty choice is "no style".
		if (presetId.length === 0) {
			await clearUniverseImageStyle(conn, access.universe.id);
			return { selectedPresetId: null };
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
	}
};
