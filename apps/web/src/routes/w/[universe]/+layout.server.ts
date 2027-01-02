/**
 * Loads everything the fixed sidebar (A2 = A) needs for every route nested under a
 * universe, Entry's entry and editor routes included: the current universe, every
 * universe for the switcher.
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
	entityCountsByUniverseIds,
	listEntityKindsForUniverse,
	universeAccessBySlug,
	universesForUser,
	waitingCount
} from '@canonry/db';
import { toKindViews } from '#lib/kinds.ts';
import { db } from '#lib/server/db.ts';
import { priceShown, providerFor } from '#lib/server/own-key.ts';
import { canonSaveRunning } from '#lib/server/jobs/store.ts';
import { universeSetupItems } from '#lib/server/universe-setup.ts';
import { IMPORT_SEEN_COOKIE, importSign } from '#lib/server/import-sign.ts';
import { shellLive } from '#lib/server/shell-live.ts';
import { DESK_COVER_COOKIE } from '#lib/theme.ts';
import type { UniverseSummary } from '#lib/components/shell/types.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ params, locals, cookies }) => {
	if (!locals.user) error(404, `no world called "${params.universe}"`);

	const database = db();

	const [access, memberRows] = await Promise.all([
		universeAccessBySlug(database, params.universe, locals.user.id),
		universesForUser(database, locals.user.id)
	]);
	if (!access) error(404, `no world called "${params.universe}"`);
	const currentRow = access.universe;

	const nameById = new Map(memberRows.map((row) => [row.id, row.name]));
	const [entityCounts, proposalsPending, kindRows, savePlanRunning, askPrice, sign, live] =
		await Promise.all([
			entityCountsByUniverseIds(
				database,
				memberRows.map((row) => row.id)
			),
			waitingCount(database, currentRow.id),
			listEntityKindsForUniverse(database, currentRow.id),
			canonSaveRunning(database, currentRow.id),
			// What Ask costs this reader: nothing when their own key answers (LOR-1695).
			providerFor(database, 'premium').then((provider) =>
				priceShown(database, locals.user!.id, 'ask.answer', provider)
			),
			importSign(database, currentRow.id, cookies.get(IMPORT_SEEN_COOKIE)),
			shellLive(
				database,
				{ userId: locals.user.id, universeId: currentRow.id },
				{ covered: cookies.get(DESK_COVER_COOKIE) === '1' }
			)
		]);
	const universes: UniverseSummary[] = memberRows.map((row) => ({
		id: row.id,
		name: row.name,
		slug: row.slug,
		kind: row.kind,
		baseUniverseName: row.baseUniverseId ? (nameById.get(row.baseUniverseId) ?? null) : null,
		entityCount: entityCounts.get(row.id) ?? 0
	}));

	const current = universes.find((universe) => universe.id === currentRow.id);
	if (!current) error(404, `no world called "${params.universe}"`);

	return {
		universeSlug: current.slug,
		current,
		universes,
		navCounts: { entries: current.entityCount, proposals: proposalsPending },
		// LOR-1591: what the Loremaster's face reads on every page of the universe.
		loremaster: { aiEnabled: currentRow.aiEnabled, savePlanRunning },
		// LOR-1230: the universe's entity kinds, shipped and its own. The root layout turns
		// these into the catalogue every component reads (`#lib/kinds-context.ts`).
		kinds: toKindViews(kindRows),
		setupItems: universeSetupItems({
			imageStyleId: currentRow.imageStyleId,
			imageStyleDeclined: currentRow.imageStyleDeclined,
			narrationStyleId: currentRow.narrationStyleId
		}),
		// An owner or an editor: the gate on `/w/` turns a viewer away (LOR-1661). Settings
		// lists the owner's own section on it.
		membershipRole: access.role,
		// The price the composer states where it spends.
		askCredits: askPrice,
		// LOR-2259: the world's import, said on every page of it until it ends and once after.
		importSign: sign,
		// LOR-2287: the session being played and the entries opened lately, for the rail.
		live
	};
};
