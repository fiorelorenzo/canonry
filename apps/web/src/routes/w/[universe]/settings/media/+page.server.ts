/** The Images and sounds section of the world's settings: the style of its pictures. */
import { fail } from '@sveltejs/kit';
import {
	chooseImageStyle,
	ImageStylePresetNotFoundError,
	listImageStylePresets
} from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { requireMember } from '../access.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe: world } = await requireMember(params, locals);
	return {
		imageStylePresets: await listImageStylePresets(db(), locals.locale),
		currentImageStyleId: world.imageStyleId,
		imageStyleDeclined: world.imageStyleDeclined
	};
};

export const actions: Actions = {
	/** The empty choice is "no style". */
	selectImageStylePreset: async ({ request, params, locals }) => {
		const access = await requireMember(params, locals);
		const pickError = messages(locals.locale).universe.settings.imageStyle.pickError;

		const presetId = (await request.formData()).get('presetId');
		if (typeof presetId !== 'string') return fail(400, { imageStyleError: pickError });
		try {
			await chooseImageStyle(db(), access.universe.id, presetId || null);
		} catch (err) {
			if (err instanceof ImageStylePresetNotFoundError) {
				return fail(400, { imageStyleError: pickError });
			}
			throw err;
		}
		return { selectedPresetId: presetId };
	}
};
