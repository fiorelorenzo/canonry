/** What the reveal page, its actions and its preview all start from. */
import { error } from '@sveltejs/kit';
import { entityWithKindBySlug, universeAccessBySlug, type RevealChosenInput } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import type { RevealPlace } from '#lib/server/reveal.ts';

export async function revealContext(
	params: { universe: string; slug: string },
	locals: App.Locals
) {
	const t = messages(locals.locale);
	const missing = () => error(404, t.entry.errors.universeNotFound(params.universe));
	if (!locals.user) missing();
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user!.id);
	if (!access) missing();
	const { universe } = access!;
	const entry = await entityWithKindBySlug(conn, universe.id, params.slug);
	if (!entry) error(404, t.entry.errors.entryNotFound(params.slug, universe.name));
	const place: RevealPlace = { universeSlug: universe.slug, entitySlug: entry!.slug };
	return { conn, universe, entry: entry!, place, userId: locals.user!.id };
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const strings = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((item) => typeof item === 'string');

const ids = (value: unknown): value is string[] =>
	strings(value) && value.every((id) => UUID.test(id));

/** The choice a request names, or null when it is malformed. An empty session is none. What
 * players already read is brought up to date with it: the page lists what that changes. */
export function choiceFrom(
	context: { universe: { id: string }; entry: { id: string }; userId: string },
	choice: {
		sessionId: unknown;
		sentences: unknown;
		headings: unknown;
		claimIds: unknown;
		imageIds: unknown;
		names: unknown;
		title: unknown;
	}
): RevealChosenInput | null {
	const { sessionId, sentences, headings, claimIds, imageIds, names, title } = choice;
	if (typeof sessionId !== 'string' || (sessionId !== '' && !UUID.test(sessionId))) return null;
	if (!strings(sentences) || !strings(headings) || !strings(names)) return null;
	if (!ids(claimIds) || !ids(imageIds) || typeof title !== 'boolean') return null;
	return {
		universeId: context.universe.id,
		entityId: context.entry.id,
		sessionEntityId: sessionId || null,
		sentences,
		headings,
		claimIds,
		imageIds,
		names,
		title,
		update: true,
		confirmedBy: context.userId
	};
}
