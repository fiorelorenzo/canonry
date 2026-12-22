/**
 * Loads everything the fixed sidebar (A2 = A) needs for every route nested under a
 * universe, Entry's entry and editor routes included: the current universe, every
 * universe for the switcher, and a short Recent list.
 *
 * Issue #86: real ownership and membership gate this now. `universeAccessBySlug`
 * returns null both for a slug that does not exist and for one that exists but this
 * account cannot see - the same 404 either way, so a probe cannot learn which case it
 * hit (the pattern requireAdmin already uses for /admin, for the same reason).
 *
 * Issue #379, decision R4 (DECISIONS.md "Round thirteen"): `setupItems` is
 * `universeSetupItems()` (`#lib/server/universe-setup.ts`) run against this universe's
 * row, never the row's own `imageStyleId`/`narrationStyleId` - `UniverseSetupItem`
 * carries only an id and a `done` boolean, so the sidebar can count what is unset
 * without this payload ever widening past that. `UniverseSummary` (the switcher's own
 * shape) is untouched: only the current universe's checklist is relevant here, not
 * every universe's.
 */
import { error } from '@sveltejs/kit';
import {
	desc,
	eq,
	listEntityKindsForUniverse,
	universeAccessBySlug,
	universesForUser
} from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import { toKindViews } from '#lib/kinds.ts';
import { db } from '#lib/server/db.ts';
import { canonSaveRunning } from '#lib/server/jobs/store.ts';
import { pendingProposalCount } from '#lib/server/proposals.ts';
import { universeSetupItems } from '#lib/server/universe-setup.ts';
import type { UniverseSummary } from '#lib/components/shell/types.ts';
import type { LayoutServerLoad } from './$types';

const SIDEBAR_RECENT_LIMIT = 5;

export const load: LayoutServerLoad = async ({ params, locals }) => {
	if (!locals.user) error(404, `no universe called "${params.universe}"`);

	const database = db();

	const access = await universeAccessBySlug(database, params.universe, locals.user.id);
	if (!access) error(404, `no universe called "${params.universe}"`);
	const currentRow = access.universe;

	const memberRows = await universesForUser(database, locals.user.id);
	const nameById = new Map(memberRows.map((row) => [row.id, row.name]));

	const universes: UniverseSummary[] = await Promise.all(
		memberRows.map(async (row) => {
			const entities = await database.query.entity.findMany({
				where: (entity, { eq }) => eq(entity.universeId, row.id),
				columns: { id: true }
			});
			return {
				id: row.id,
				name: row.name,
				slug: row.slug,
				kind: row.kind,
				baseUniverseName: row.baseUniverseId ? (nameById.get(row.baseUniverseId) ?? null) : null,
				entityCount: entities.length
			};
		})
	);

	const current = universes.find((universe) => universe.id === currentRow.id);
	if (!current) error(404, `no universe called "${params.universe}"`);

	const [recent, proposalsPending, kindRows, savePlanRunning] = await Promise.all([
		database
			.select({ id: entity.id, name: entity.name, slug: entity.slug, type: entityKind.key })
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(eq(entity.universeId, currentRow.id))
			.orderBy(desc(entity.updatedAt))
			.limit(SIDEBAR_RECENT_LIMIT),
		pendingProposalCount(database, currentRow.id),
		listEntityKindsForUniverse(database, currentRow.id),
		canonSaveRunning(database, currentRow.id)
	]);

	return {
		universeSlug: current.slug,
		current,
		universes,
		recent,
		navCounts: { entries: current.entityCount, proposals: proposalsPending },
		// LOR-1591: what the Loremaster's face reads on every page of the universe.
		loremaster: { aiEnabled: currentRow.aiEnabled, savePlanRunning },
		// LOR-1230: the universe's entity kinds, shipped and its own. The root layout turns
		// these into the catalogue every component reads (`#lib/kinds-context.ts`).
		kinds: toKindViews(kindRows),
		setupItems: universeSetupItems({
			imageStyleId: currentRow.imageStyleId,
			narrationStyleId: currentRow.narrationStyleId
		}),
		// Threaded to the edit action below and to any future write surface under this
		// subtree, so "may this account save here" is answered once per request rather
		// than re-derived per page.
		membershipRole: access.role
	};
};
