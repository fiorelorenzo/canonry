/**
 * Deleting one entry (LOR-1319): what goes with it, what happens to the entries that mention
 * it, and one button. A member who only reads the world is stopped before this route
 * (`route-gate.ts`).
 */
import { error, fail, redirect } from '@sveltejs/kit';
import {
	entityWithKindBySlug,
	entryDeletionImpact,
	gmMentionTargets,
	EntryDeletionBlockedError,
	universeAccessBySlug
} from '@canonry/db';
import { queueHref } from '#lib/components/proposals/queue.ts';
import { buildNameIndex } from '#lib/components/entry/live-links.ts';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { deleteEntryAndLeftovers } from '#lib/server/entry-deletion.ts';
import { entriesCiting } from '#lib/server/entry-mentions.ts';
import type { Actions, PageServerLoad } from './$types';

async function loadEntry(locals: App.Locals, universeSlug: string, entrySlug: string) {
	const t = messages(locals.locale).entry.errors;
	if (!locals.user) error(404, t.universeNotFound(universeSlug));
	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access) error(404, t.universeNotFound(universeSlug));
	const current = await entityWithKindBySlug(conn, access.universe.id, entrySlug);
	if (!current) error(404, t.entryNotFound(entrySlug, access.universe.name));
	return { conn, world: access.universe, current };
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const { conn, world, current } = await loadEntry(locals, params.universe, params.slug);
	// LOR-2277: who cites it, as the entry's own "Cited in" counts them.
	const targets = await gmMentionTargets(conn, world.id);
	const [impact, citedIn] = await Promise.all([
		entryDeletionImpact(conn, world.id, current.id),
		entriesCiting(conn, world.id, current, targets, buildNameIndex(targets))
	]);
	return { entry: { name: current.name, slug: current.slug }, impact, citedIn };
};

export const actions: Actions = {
	delete: async ({ params, locals }) => {
		const { conn, world, current } = await loadEntry(locals, params.universe, params.slug);
		let deleted;
		try {
			deleted = await deleteEntryAndLeftovers(conn, {
				universeId: world.id,
				entityId: current.id
			});
		} catch (err) {
			if (!(err instanceof EntryDeletionBlockedError)) throw err;
			return fail(409, { error: messages(locals.locale).entry.deletion.importRunning });
		}
		const first = deleted?.proposalIds[0];
		redirect(303, first ? queueHref(world.slug, { item: first }) : `/w/${world.slug}/entries`);
	}
};
