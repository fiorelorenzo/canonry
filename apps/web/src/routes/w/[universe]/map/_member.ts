import { error } from '@sveltejs/kit';
import { universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';

/** A raw request skips the layout's `load`, so membership is checked again here. */
export async function memberUniverse(userId: string | undefined, slug: string) {
	const access = userId ? await universeAccessBySlug(db(), slug, userId) : undefined;
	if (!access) error(404, `no universe called "${slug}"`);
	return access.universe;
}
