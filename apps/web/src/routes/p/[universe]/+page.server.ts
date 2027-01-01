/**
 * #530, decision "W2 = A the campaign diary" (round eighteen): the wiki's own index is
 * the sessions the party has met, newest first, each carrying its own prose and what was
 * learned that night. `loadPlayerDiary` is the one seam - see its own doc comment in
 * `#lib/server/players.ts` - so #85's leak test calls exactly this load, not a re-derivation.
 * `cast` is who came up each night and `outside` what they know from no night (LOR-2273).
 */
import { db } from '#lib/server/db.ts';
import { loadPlayerNights, loadPlayerDiary } from '#lib/server/players.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent }) => {
	const { universe, locale } = await parent();
	const diary = await loadPlayerDiary(db(), universe.id, universe.slug, locale);
	const nights = await loadPlayerNights(db(), universe.id, diary.sessions, diary.mentionTargets);
	return { ...diary, ...nights };
};
