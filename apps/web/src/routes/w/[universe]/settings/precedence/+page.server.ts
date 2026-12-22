/**
 * Precedence, for a derived world only (#19, A2): the source pages this world's entries
 * supersede.
 */
import { error, fail } from '@sveltejs/kit';
import {
	createSupersede,
	eq,
	listDataSourcesForUniverse,
	listSupersedesForUniverse,
	removeSupersede,
	SupersedeAlreadyExistsError
} from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { requireMember, requireWriter } from '../access.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe: world } = await requireMember(params, locals);
	if (!world.baseUniverseId) error(404, `"${params.universe}" is not a derived universe`);
	const conn = db();
	const [supersedes, baseDataSources, universeEntities] = await Promise.all([
		listSupersedesForUniverse(conn, world.id),
		listDataSourcesForUniverse(conn, world.baseUniverseId),
		conn
			.select({ id: entity.id, name: entity.name })
			.from(entity)
			.where(eq(entity.universeId, world.id))
			.orderBy(entity.name)
	]);
	return {
		supersedes,
		baseDataSources: baseDataSources.map((source) => ({ id: source.id, name: source.name })),
		universeEntities
	};
};

export const actions: Actions = {
	addSupersede: async ({ request, params, locals }) => {
		const access = await requireWriter(params, locals);
		const conn = db();
		const tp = messages(locals.locale).universe.settings.precedence;
		if (!access.universe.baseUniverseId) {
			return fail(400, { message: tp.onlyDerivedError });
		}

		const form = await request.formData();
		const entityId = form.get('entityId');
		const dataSourceId = form.get('dataSourceId');
		const sourceUrl = form.get('sourceUrl');
		const note = form.get('note');
		if (typeof entityId !== 'string' || entityId.length === 0) {
			return fail(400, { message: tp.pickEntryError });
		}
		if (typeof dataSourceId !== 'string' || dataSourceId.length === 0) {
			return fail(400, { message: tp.pickSourceError });
		}
		if (typeof sourceUrl !== 'string' || sourceUrl.trim().length === 0) {
			return fail(400, { message: tp.sourceUrlRequiredError });
		}

		// LOR-1684: both ids come from the form, so each has to be one this page offers: an
		// entry of this world, and a source of its base.
		const [own, sources] = await Promise.all([
			conn.query.entity.findFirst({
				columns: { id: true },
				where: (entity, { and, eq }) =>
					and(eq(entity.id, entityId), eq(entity.universeId, access.universe.id))
			}),
			listDataSourcesForUniverse(conn, access.universe.baseUniverseId)
		]);
		if (!own) return fail(404, { message: tp.pickEntryError });
		if (!sources.some((source) => source.id === dataSourceId)) {
			return fail(404, { message: tp.pickSourceError });
		}

		try {
			await createSupersede(conn, {
				universeId: access.universe.id,
				entityId,
				dataSourceId,
				sourceUrl: sourceUrl.trim(),
				note: typeof note === 'string' ? note.trim() : undefined
			});
		} catch (err) {
			if (err instanceof SupersedeAlreadyExistsError) {
				return fail(400, { message: tp.alreadySupersededError });
			}
			throw err;
		}
		return { added: true };
	},

	removeSupersede: async ({ request, params, locals }) => {
		const access = await requireWriter(params, locals);
		const conn = db();

		const form = await request.formData();
		const id = form.get('id');
		if (typeof id !== 'string' || id.length === 0) {
			return fail(400, {
				message: messages(locals.locale).universe.settings.precedence.missingIdError
			});
		}
		await removeSupersede(conn, access.universe.id, id);
		return { removed: true };
	}
};
