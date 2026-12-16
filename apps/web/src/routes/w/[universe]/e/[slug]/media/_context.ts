/**
 * Shared universe+entity+role resolution for every endpoint under this route (#66, #71).
 * `_`-prefixed so SvelteKit never treats it as a route of its own. Mirrors the pattern
 * the edit page's own `loadUniverseAndEntity` already established (issue #86): each
 * write surface re-checks membership itself, since a raw POST never runs the layout's
 * `load` first.
 */
import { error } from '@sveltejs/kit';
import { entityWithKindBySlug, universeAccessBySlug, type Db } from '@canonry/db';
import type { ShippedEntityKind, UniverseMemberRole } from '@canonry/db/schema';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { rootKindOf } from '#lib/server/kinds.ts';

export interface MediaRequestContext {
	conn: Db;
	universe: { id: string; imageStyleId: string | null; aiEnabled: boolean };
	entity: {
		id: string;
		name: string;
		/** The shipped kind the entry renders as - itself for a shipped kind, the kind it sits
		 * under for a GM's own. #366 reads a cover's shape off it, and the table that holds
		 * those shapes has an entry for the six shipped kinds only. */
		coverKind: ShippedEntityKind;
		body: string;
		imagePromptModifier: string | null;
		/** Issue #385: the DELETE route's cover refusal reads this straight off the
		 * context instead of a second query - one round trip already carries the row,
		 * so there is no reason to fetch it twice. */
		coverAssetId: string | null;
	};
	role: UniverseMemberRole;
	userId: string;
}

export async function loadMediaContext(
	locals: App.Locals,
	universeSlug: string,
	entitySlug: string
): Promise<MediaRequestContext> {
	if (!locals.user) error(404, messages(locals.locale).entry.errors.universeNotFound(universeSlug));

	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access) error(404, messages(locals.locale).entry.errors.universeNotFound(universeSlug));
	const world = access.universe;

	const current = await entityWithKindBySlug(conn, world.id, entitySlug);
	if (!current)
		error(404, messages(locals.locale).entry.errors.entryNotFound(entitySlug, world.name));

	return {
		conn,
		universe: { id: world.id, imageStyleId: world.imageStyleId, aiEnabled: world.aiEnabled },
		entity: {
			id: current.id,
			name: current.name,
			coverKind: await rootKindOf(conn, world.id, current.type),
			body: current.body,
			imagePromptModifier: current.imagePromptModifier,
			coverAssetId: current.coverAssetId
		},
		role: access.role,
		userId: locals.user.id
	};
}

/** A viewer may look (the layout already let them in) but never spend or write (#71's
 * guardrail-adjacent principle applies to money too - only owner/editor may generate,
 * attach or edit a style override), matching the edit page's own 403-not-404 reasoning:
 * existence is not what is being hidden here. */
export function requireWriter(locals: App.Locals, role: UniverseMemberRole): void {
	if (role === 'viewer') error(403, messages(locals.locale).entry.errors.viewerCannotGenerateMedia);
}
