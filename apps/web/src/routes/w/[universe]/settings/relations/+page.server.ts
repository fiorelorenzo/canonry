/**
 * `/w/[universe]/settings/relations`: issue #192, decision K1 (DECISIONS.md "Round six").
 * The relation catalogue a GM can actually see and act on - the shipped ten plus this
 * universe's own types, with a real usage count, and rename/widen/merge for the
 * universe's own, new and delete (LOR-2267). A section of the world's settings (RD13).
 *
 * Every write below is plain GM-initiated CRUD, not a proposal: guardrail 1 covers a
 * model's output landing unreviewed, and nothing here is a model's output. The queries
 * in `packages/db/src/queries/relation-types.ts` enforce the shipped-catalogue-is-
 * read-only rule structurally (every mutation filters on `universe_id = universeId`, so
 * a shipped row can never match), so this file's job is just turning a
 * thrown error into a `fail()` a dialog can show.
 *
 * The edit form (`renameRelationType`) carries the authored pair and one pair per shipped
 * locale: a blank locale pair falls back to the authored words, a half-filled one is refused
 * before anything is written.
 */
import { error, fail } from '@sveltejs/kit';
import {
	clearRelationTypeLabel,
	createGmRelationType,
	deleteRelationType,
	mergeRelationTypes,
	renameRelationType,
	setRelationTypeLabel,
	widenRelationType,
	forkShippedRelationType,
	listRelationTypesForUniverse,
	RelationTypeInUseError,
	RelationTypeInvalidError,
	RelationTypeInverseUnavailableError,
	RelationTypeLabelConflictError,
	RelationTypeLiteralRangeError,
	RelationTypeMergeNotAdmittedError,
	RelationTypeNotMergeableError,
	RelationTypeNotOwnedError,
	RelationTypeNotShippedError,
	RelationTypeProposalPendingError,
	universeAccessBySlug,
	type Db,
	type UniverseAccess
} from '@canonry/db';
import type {
	PredicateObjectKind,
	PredicateValueType,
	RelationCardinality
} from '@canonry/db/schema';
import { kindCatalogueFor } from '#lib/server/kinds.ts';
import type { KindCatalogue } from '#lib/kinds.ts';
import { LOCALES, messages, type Locale } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { universeSetupItems } from '#lib/server/universe-setup.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';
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

/** What every action here starts from: the signed-in GM's own world and this page's words. */
async function actionContext({ params, locals }: RequestEvent) {
	if (!locals.user) error(404, `No world named "${params.universe}"`);
	const conn = db();
	const userId = locals.user.id;
	const access = await requireMembership(conn, params.universe, userId);
	return { conn, access, userId, t: messages(locals.locale).universe.relations };
}

/** The entry kinds a widen or a fork adds at each end. Only kinds this universe has: the
 * arrays hold entity kind keys, and a key it does not know would be an allowance nothing
 * could ever match. */
async function addedEnds(conn: Db, universeId: string, locale: Locale, form: FormData) {
	const kinds = await kindCatalogueFor(conn, universeId, locale);
	const known = (name: string) =>
		form.getAll(name).filter((v): v is string => typeof v === 'string' && kinds.has(v));
	return { addFrom: known('addFrom'), addTo: known('addTo') };
}

/** Issue #648: `fork`, `addFrom` and `addTo` are the review queue's own shipped-refusal
 * notice linking in - the type the accept refused and the ends it needs, so the GM lands
 * on the question instead of on a page that makes them remember it. Every value is
 * validated here rather than trusted: an entity kind this universe does not have is
 * dropped, and the id is only ever matched against a shipped row this universe can see
 * (`RelationCatalogue`'s own lookup), so a hand-typed link opens a dialog or nothing. */
function forkFromUrl(
	url: URL,
	kinds: KindCatalogue
): {
	forkTypeId: string | null;
	forkAddFrom: string[];
	forkAddTo: string[];
} {
	const forkTypeId = url.searchParams.get('fork');
	const admitted = (values: string[]): string[] => values.filter((value) => kinds.has(value));
	return {
		forkTypeId: forkTypeId && forkTypeId.length > 0 ? forkTypeId : null,
		forkAddFrom: admitted(url.searchParams.getAll('addFrom')),
		forkAddTo: admitted(url.searchParams.getAll('addTo'))
	};
}

export const load: PageServerLoad = async ({ params, url, locals }) => {
	if (!locals.user) error(404, `No world named "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `No world named "${params.universe}"`);

	const types = await listRelationTypesForUniverse(conn, access.universe.id);

	return {
		universeSlug: access.universe.slug,
		universeName: access.universe.name,
		setupItems: universeSetupItems(access.universe),
		types,
		...forkFromUrl(url, await kindCatalogueFor(conn, access.universe.id, locals.locale))
	};
};

const CARDINALITIES: readonly RelationCardinality[] = [
	'one_to_one',
	'one_to_many',
	'many_to_one',
	'many_to_many'
];
const VALUE_TYPES: readonly PredicateValueType[] = ['text', 'number', 'boolean'];
const OBJECT_KINDS: readonly PredicateObjectKind[] = ['entity', 'literal'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function oneOf<T extends string>(
	options: readonly T[],
	value: FormDataEntryValue | null
): T | null {
	return typeof value === 'string' ? (options.find((option) => option === value) ?? null) : null;
}

/** Whether a type of this world already goes by this name, in any language. */
async function labelTaken(conn: Db, universeId: string, label: string): Promise<boolean> {
	const wanted = label.toLocaleLowerCase();
	const types = await listRelationTypesForUniverse(conn, universeId);
	return types.some((row) =>
		[
			row.label,
			...Object.values(row.labels ?? {}).map((reading) => reading.label),
			...(row.universeId === null
				? LOCALES.map((loc) => messages(loc).relationTypeLabel(row.key)?.label)
				: [])
		].some((name) => name?.toLocaleLowerCase() === wanted)
	);
}

export const actions: Actions = {
	/** LOR-1231, LOR-2267: the GM's own link type, which applies at once. The validation the
	 * form ran, and the accept path, runs again inside `createGmRelationType`, and the database
	 * is under both. A name any type already goes by, in any language, is refused. */
	createRelationType: async (event) => {
		const { conn, access, userId, t } = await actionContext(event);
		const { request, locals } = event;

		const form = await request.formData();
		const label = String(form.get('label') ?? '').trim();
		const symmetric = form.get('symmetric') === 'on';
		const objectKind = oneOf(OBJECT_KINDS, form.get('objectKind')) ?? 'entity';
		const cardinality = oneOf(CARDINALITIES, form.get('cardinality'));
		const valueType = oneOf(VALUE_TYPES, form.get('valueType'));
		const inverseChoice = String(form.get('inverseOfTypeId') ?? '');
		const refuse = (message: string, status = 400) =>
			fail(status, { action: 'create' as const, error: message });
		if (label.length === 0) return refuse(t.predicate.labelRequiredError);
		if (!cardinality) return refuse(t.predicate.notAllowedError);
		// A symmetric predicate and a value read the same both ways, so they keep the label.
		const inverseLabel =
			symmetric || objectKind === 'literal' ? label : String(form.get('inverseLabel') ?? '').trim();
		if (inverseLabel.length === 0) return refuse(t.predicate.inverseLabelRequiredError);
		const over = overLimit(locals.locale, MAX_NAME_CHARS, label, inverseLabel);
		if (over) return refuse(over);
		if (await labelTaken(conn, access.universe.id, label)) {
			return refuse(t.predicate.conflictError, 409);
		}

		try {
			await createGmRelationType(conn, {
				universeId: access.universe.id,
				userId,
				locale: locals.locale,
				label,
				inverseLabel,
				cardinality,
				objectKind,
				valueType: objectKind === 'literal' ? valueType : null,
				allowedFrom: form.getAll('allowedFrom').filter((v): v is string => typeof v === 'string'),
				allowedTo: form.getAll('allowedTo').filter((v): v is string => typeof v === 'string'),
				symmetric,
				transitive: form.get('transitive') === 'on',
				functional: form.get('functional') === 'on',
				temporal: form.get('temporal') === 'on',
				inverseOfTypeId: UUID.test(inverseChoice) ? inverseChoice : null
			});
		} catch (err) {
			if (err instanceof RelationTypeInvalidError) {
				return refuse(err.violations.map((code) => t.predicate.violation[code]).join(' '));
			}
			if (err instanceof RelationTypeLabelConflictError)
				return refuse(t.predicate.conflictError, 409);
			if (err instanceof RelationTypeProposalPendingError)
				return refuse(t.predicate.pendingError, 409);
			if (err instanceof RelationTypeInverseUnavailableError) {
				return refuse(t.predicate.inverseUnavailableError, 409);
			}
			throw err;
		}
		return { action: 'create' as const, createdLabel: label };
	},

	/** Only a type nothing is said with goes; one in use is merged instead. */
	deleteRelationType: async (event) => {
		const { conn, access, t } = await actionContext(event);
		const typeId = String((await event.request.formData()).get('typeId') ?? '');
		const refuse = (message: string, status = 400) =>
			fail(status, { action: 'delete' as const, error: message });
		if (!UUID.test(typeId)) return refuse(t.remove.notOwnedError);
		try {
			await deleteRelationType(conn, access.universe.id, typeId);
		} catch (err) {
			if (err instanceof RelationTypeNotOwnedError) return refuse(t.remove.notOwnedError, 403);
			if (err instanceof RelationTypeInUseError) return refuse(t.remove.inUseError, 409);
			throw err;
		}
		return { action: 'delete' as const };
	},

	renameRelationType: async (event) => {
		const { conn, access, t } = await actionContext(event);
		const { request, locals } = event;

		const form = await request.formData();
		const typeId = form.get('typeId');
		const label = form.get('label');
		const inverseLabel = form.get('inverseLabel');
		if (typeof typeId !== 'string' || typeId.length === 0) {
			return fail(400, { action: 'rename' as const, typeId: '', error: t.rename.notOwnedError });
		}
		const trimmedLabel = typeof label === 'string' ? label.trim() : '';
		const trimmedInverse = typeof inverseLabel === 'string' ? inverseLabel.trim() : '';
		if (trimmedLabel.length === 0) {
			return fail(400, { action: 'rename' as const, typeId, error: t.rename.labelRequiredError });
		}
		if (trimmedInverse.length === 0) {
			return fail(400, {
				action: 'rename' as const,
				typeId,
				error: t.rename.inverseLabelRequiredError
			});
		}
		const over = overLimit(locals.locale, MAX_NAME_CHARS, trimmedLabel, trimmedInverse);
		if (over) return fail(400, { action: 'rename' as const, typeId, error: over });

		// Every language is checked before anything is written.
		const translations: { locale: Locale; label: string; inverseLabel: string }[] = [];
		for (const locale of LOCALES) {
			if (!form.has(`label_${locale}`)) continue;
			const own = String(form.get(`label_${locale}`)).trim();
			const inverse = String(form.get(`inverseLabel_${locale}`) ?? '').trim();
			const tooLong = overLimit(locals.locale, MAX_NAME_CHARS, own, inverse);
			if (tooLong) return fail(400, { action: 'rename' as const, typeId, error: tooLong });
			if ((own.length === 0) !== (inverse.length === 0)) {
				return fail(400, {
					action: 'rename' as const,
					typeId,
					error: t.translate.incompletePairError
				});
			}
			translations.push({ locale, label: own, inverseLabel: inverse });
		}

		try {
			await renameRelationType(conn, access.universe.id, typeId, {
				label: trimmedLabel,
				inverseLabel: trimmedInverse
			});
			for (const translation of translations) {
				if (translation.label.length === 0) {
					await clearRelationTypeLabel(conn, access.universe.id, typeId, translation.locale);
				} else {
					await setRelationTypeLabel(conn, access.universe.id, typeId, {
						...translation,
						authorKind: 'human'
					});
				}
			}
		} catch (err) {
			if (err instanceof RelationTypeNotOwnedError) {
				return fail(403, { action: 'rename' as const, typeId, error: t.rename.notOwnedError });
			}
			if (err instanceof RelationTypeLabelConflictError) {
				return fail(400, { action: 'rename' as const, typeId, error: t.rename.conflictError });
			}
			throw err;
		}
		return { action: 'rename' as const, typeId };
	},

	widenRelationType: async (event) => {
		const { conn, access, t } = await actionContext(event);
		const { request, locals } = event;

		const form = await request.formData();
		const typeId = form.get('typeId');
		const { addFrom, addTo } = await addedEnds(conn, access.universe.id, locals.locale, form);
		if (typeof typeId !== 'string' || typeId.length === 0) {
			return fail(400, { action: 'widen' as const, typeId: '', error: t.widen.notOwnedError });
		}
		if (addFrom.length === 0 && addTo.length === 0) {
			return fail(400, { action: 'widen' as const, typeId, error: t.widen.noChangeError });
		}

		try {
			await widenRelationType(conn, access.universe.id, typeId, {
				addFrom,
				addTo
			});
		} catch (err) {
			if (err instanceof RelationTypeNotOwnedError) {
				return fail(403, { action: 'widen' as const, typeId, error: t.widen.notOwnedError });
			}
			// The dialog offers no range for a value, so this is a stale page or a hand-built post.
			if (err instanceof RelationTypeLiteralRangeError) {
				return fail(400, { action: 'widen' as const, typeId, error: t.widen.literalRangeError });
			}
			throw err;
		}
		return { action: 'widen' as const, typeId };
	},

	/** Issue #648: the manual half of `resolveAdmissionGap`'s shipped branch. `widenRelationType`
	 * above cannot serve a shipped row and never will (decision L1: a shipped key is API
	 * surface), so a GM whose accept was refused on one of the ten gets their own copy of that
	 * type here instead, wide enough for the pair the refusal named. Same kind of write as the
	 * three above it: plain GM-initiated CRUD, nothing a model authored, and nothing that
	 * reaches canon - the relation that sent the GM here is still a proposal waiting for its
	 * own accept, which is what `createdLabel` is shown for. */
	forkShippedRelationType: async (event) => {
		const { conn, access, t } = await actionContext(event);
		const { request, locals } = event;

		const form = await request.formData();
		const typeId = form.get('typeId');
		const { addFrom, addTo } = await addedEnds(conn, access.universe.id, locals.locale, form);
		if (typeof typeId !== 'string' || typeId.length === 0) {
			return fail(400, { action: 'fork' as const, typeId: '', error: t.fork.notShippedError });
		}
		if (addFrom.length === 0 && addTo.length === 0) {
			return fail(400, { action: 'fork' as const, typeId, error: t.fork.noChangeError });
		}

		let created;
		try {
			created = await forkShippedRelationType(conn, access.universe.id, typeId, {
				addFrom,
				addTo
			});
		} catch (err) {
			if (err instanceof RelationTypeNotShippedError) {
				return fail(400, { action: 'fork' as const, typeId, error: t.fork.notShippedError });
			}
			if (err instanceof RelationTypeLabelConflictError) {
				return fail(409, { action: 'fork' as const, typeId, error: t.fork.conflictError });
			}
			throw err;
		}
		// The fork carries the shipped type's own label, so this reads in the catalogue's own
		// words for a shipped key (#196) exactly like every other row does.
		return { action: 'fork' as const, typeId, createdLabel: created.label };
	},

	mergeRelationTypes: async (event) => {
		const { conn, access, t } = await actionContext(event);
		const { request } = event;

		const form = await request.formData();
		const fromTypeId = form.get('fromTypeId');
		const intoTypeId = form.get('intoTypeId');
		if (typeof fromTypeId !== 'string' || fromTypeId.length === 0) {
			return fail(400, { action: 'merge' as const, error: t.merge.notOwnedError });
		}
		if (typeof intoTypeId !== 'string' || intoTypeId.length === 0) {
			return fail(400, { action: 'merge' as const, error: t.merge.sameTypeError });
		}
		if (fromTypeId === intoTypeId) {
			return fail(400, { action: 'merge' as const, error: t.merge.sameTypeError });
		}

		try {
			const result = await mergeRelationTypes(conn, access.universe.id, {
				fromTypeId,
				intoTypeId
			});
			return {
				action: 'merge' as const,
				movedCount: result.movedCount,
				dedupedCount: result.dedupedCount,
				intoLabel: result.intoType.label,
				intoKey: result.intoType.key
			};
		} catch (err) {
			if (err instanceof RelationTypeNotOwnedError) {
				return fail(403, { action: 'merge' as const, error: t.merge.notOwnedError });
			}
			// The form lists only predicates that point at an entry, so this is a stale page or a
			// hand-built request; the answer is the same sentence as picking the same type twice.
			if (err instanceof RelationTypeNotMergeableError) {
				return fail(400, { action: 'merge' as const, error: t.merge.sameTypeError });
			}
			// LOR-1233: the claims that would move must satisfy the surviving type.
			if (err instanceof RelationTypeMergeNotAdmittedError) {
				return fail(409, {
					action: 'merge' as const,
					error: t.merge.notAdmittedError(err.claimCount, err.intoLabel)
				});
			}
			throw err;
		}
	}
};
