/**
 * `/w/[universe]/settings/kinds`: LOR-1230, the entity kind catalogue a GM can see and act on - the
 * six kinds Canonry ships plus this universe's own, each own kind under an existing one,
 * with a real usage count, and add, edit (rename and per-language names) and delete for the
 * universe's own. It sits beside `/w/[universe]/relations` and is linked from the same two
 * places (the Settings page's Canon group and the Entries surface), by the same decision
 * that moved the relation catalogue there (DECISIONS.md Y4).
 *
 * Every write below is plain GM-initiated CRUD, not a proposal: guardrail 1 covers a model's
 * output landing unreviewed, and nothing here is a model's output. The queries in
 * `packages/db/src/queries/entity-kinds.ts` keep the shipped six read-only structurally (every
 * mutation filters on `universe_id = universeId`), so this file's job is turning a
 * thrown error into a `fail()` a dialog can show.
 */
import { error, fail } from '@sveltejs/kit';
import {
	clearEntityKindLabel,
	createEntityKind,
	deleteEntityKind,
	EntityKindInUseError,
	EntityKindLabelConflictError,
	EntityKindNotOwnedError,
	EntityKindShippedKeyError,
	listEntityKindsForUniverse,
	pendingProposalCountsByKind,
	renameEntityKind,
	setEntityKindLabel,
	UnknownEntityKindError,
	universeAccessBySlug,
	type Db,
	type UniverseAccess
} from '@canonry/db';
import { LOCALES, messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { universeSetupItems } from '#lib/server/universe-setup.ts';
import type { Actions, PageServerLoad } from './$types';
import { overLimit } from '#lib/server/over-limit.ts';
import { MAX_NAME_CHARS } from '#lib/bounds.ts';

async function requireMembership(
	conn: Db,
	universe: string,
	userId: string
): Promise<UniverseAccess> {
	const access = await universeAccessBySlug(conn, universe, userId);
	if (!access) error(404, `No world named "${universe}"`);
	return access;
}

/** The per-language names a form submitted, one field per shipped locale (`label_<locale>`),
 * with blank ones left out: a blank language means "no reading here", not "an empty name". */
function submittedLabels(form: FormData): Record<string, string> {
	const out: Record<string, string> = {};
	for (const loc of LOCALES) {
		const value = form.get(`label_${loc}`);
		if (typeof value === 'string' && value.trim().length > 0) out[loc] = value.trim();
	}
	return out;
}

/** Whether any kind of this world already goes by one of these names, in any language: two
 * kinds a GM cannot tell apart by name are one too many. */
async function nameTaken(
	conn: Db,
	universeId: string,
	names: string[],
	except?: string
): Promise<boolean> {
	const wanted = new Set(names.map((name) => name.toLocaleLowerCase()));
	const catalogue = await listEntityKindsForUniverse(conn, universeId);
	return catalogue.some(
		(row) =>
			row.id !== except &&
			[
				row.label,
				...Object.values(row.labels ?? {}).map((reading) => reading.label),
				...(row.universeId === null
					? LOCALES.map((loc) => messages(loc).universe.kinds.entityTypeLabel(row.key))
					: [])
			].some((name) => wanted.has(name.toLocaleLowerCase()))
	);
}

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) error(404, `No world named "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `No world named "${params.universe}"`);

	// The layout carries the same list as `kinds` for the whole app; this page needs the
	// full rows (ids, the per-language names), so it reads them itself.
	const [catalogue, pending] = await Promise.all([
		listEntityKindsForUniverse(conn, access.universe.id, { withUsage: true }),
		pendingProposalCountsByKind(conn, access.universe.id)
	]);

	return {
		universeSlug: access.universe.slug,
		universeName: access.universe.name,
		setupItems: universeSetupItems(access.universe),
		catalogue: catalogue.map((row) => ({
			id: row.id,
			key: row.key,
			label: row.label,
			parentKey: row.parentKey,
			rootKey: row.rootKey,
			shipped: row.universeId === null,
			usageCount: row.usageCount ?? 0,
			pendingProposalCount: pending[row.key] ?? 0,
			labels: row.labels
				? Object.fromEntries(Object.entries(row.labels).map(([loc, v]) => [loc, v.label]))
				: null,
			childCount: catalogue.filter((other) => other.parentKey === row.key).length
		}))
	};
};

export const actions: Actions = {
	createEntityKind: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No world named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.kinds.add;

		const form = await request.formData();
		const label = form.get('label');
		const parentKey = form.get('parentKey');
		const trimmed = typeof label === 'string' ? label.trim() : '';
		if (trimmed.length === 0)
			return fail(400, { action: 'add' as const, error: t.labelRequiredError });
		if (typeof parentKey !== 'string' || parentKey.length === 0) {
			return fail(400, { action: 'add' as const, error: t.parentRequiredError });
		}
		const over = overLimit(
			locals.locale,
			MAX_NAME_CHARS,
			trimmed,
			...Object.values(submittedLabels(form))
		);
		if (over) return fail(400, { action: 'add' as const, error: over });
		const names = [trimmed, ...Object.values(submittedLabels(form))];
		if (await nameTaken(conn, access.universe.id, names)) {
			return fail(409, { action: 'add' as const, error: t.conflictError });
		}

		try {
			const created = await createEntityKind(conn, access.universe.id, {
				label: trimmed,
				parentKey,
				labels: submittedLabels(form)
			});
			return { action: 'add' as const, createdLabel: created.label };
		} catch (err) {
			if (err instanceof EntityKindLabelConflictError) {
				return fail(409, { action: 'add' as const, error: t.conflictError });
			}
			if (err instanceof EntityKindShippedKeyError) {
				return fail(409, { action: 'add' as const, error: t.shippedKeyError });
			}
			if (err instanceof UnknownEntityKindError) {
				return fail(400, { action: 'add' as const, error: t.unknownParentError });
			}
			throw err;
		}
	},

	editEntityKind: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No world named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.kinds.edit;

		const form = await request.formData();
		const kindId = form.get('kindId');
		const label = form.get('label');
		if (typeof kindId !== 'string' || kindId.length === 0) {
			return fail(400, { action: 'edit' as const, kindId: '', error: t.notOwnedError });
		}
		const trimmed = typeof label === 'string' ? label.trim() : '';
		if (trimmed.length === 0) {
			return fail(400, { action: 'edit' as const, kindId, error: t.labelRequiredError });
		}
		const labels = submittedLabels(form);
		const over = overLimit(locals.locale, MAX_NAME_CHARS, trimmed, ...Object.values(labels));
		if (over) return fail(400, { action: 'edit' as const, kindId, error: over });
		if (await nameTaken(conn, access.universe.id, [trimmed, ...Object.values(labels)], kindId)) {
			return fail(409, { action: 'edit' as const, kindId, error: t.conflictError });
		}
		try {
			await renameEntityKind(conn, access.universe.id, kindId, trimmed);
			for (const loc of LOCALES) {
				const text = labels[loc];
				if (text === undefined) {
					await clearEntityKindLabel(conn, access.universe.id, kindId, loc);
				} else {
					await setEntityKindLabel(conn, access.universe.id, kindId, {
						locale: loc,
						label: text,
						authorKind: 'human'
					});
				}
			}
		} catch (err) {
			if (err instanceof EntityKindNotOwnedError) {
				return fail(403, { action: 'edit' as const, kindId, error: t.notOwnedError });
			}
			if (err instanceof EntityKindLabelConflictError) {
				return fail(409, { action: 'edit' as const, kindId, error: t.conflictError });
			}
			throw err;
		}
		return { action: 'edit' as const, kindId };
	},

	deleteEntityKind: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No world named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.kinds.remove;

		const form = await request.formData();
		const kindId = form.get('kindId');
		if (typeof kindId !== 'string' || kindId.length === 0) {
			return fail(400, { action: 'delete' as const, kindId: '', error: t.notOwnedError });
		}
		try {
			await deleteEntityKind(conn, access.universe.id, kindId);
		} catch (err) {
			if (err instanceof EntityKindNotOwnedError) {
				return fail(403, { action: 'delete' as const, kindId, error: t.notOwnedError });
			}
			if (err instanceof EntityKindInUseError) {
				return fail(409, {
					action: 'delete' as const,
					kindId,
					error: t.inUseError(
						err.entryCount,
						err.childCount,
						err.relationTypeCount,
						err.proposalCount
					)
				});
			}
			throw err;
		}
		return { action: 'delete' as const, kindId };
	}
};
