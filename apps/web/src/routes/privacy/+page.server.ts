import { ownTextKeysEnabled } from '@canonry/ai';
import { localSoundOn } from '#lib/server/media.ts';
import type { PageServerLoad } from './$types';

/** LOR-1695 and LOR-2292: the page says what a saved provider key does on this deployment, and
 * where its sounds are made. */
export const load: PageServerLoad = () => ({
	ownTextKeys: ownTextKeysEnabled(),
	localSound: localSoundOn()
});
