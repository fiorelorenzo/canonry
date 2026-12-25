/**
 * `/w/[universe]/settings/relations`: issue #192, decision K1 (DECISIONS.md "Round six").
 * The relation catalogue a GM can actually see and act on - the shipped ten plus this
 * universe's own types, with a real usage count, and rename/widen/merge for the
 * universe's own. A section of the world's settings (RD13).
 *
 * Every write below is plain GM-initiated CRUD, not a proposal: guardrail 1 covers a
 * model's output landing unreviewed, and nothing here is a model's output. The queries
 * in `packages/db/src/queries/relation-types.ts` enforce the shipped-catalogue-is-
 * read-only rule structurally (every mutation filters on `universe_id = universeId`, so
 * a shipped row can never match), so this file's job is just turning a
 * thrown error into a `fail()` a dialog can show.
 *
 * `translateRelationType` (#198) is the same kind of write as the three above it, one
 * `LOCALES` loop wider: one submit from `TranslateRelationTypeDialog` carries every
 * shipped locale's field pair for one type, and this action writes or clears each
 * locale in turn - a blank pair clears that locale back to fallback, a filled pair
 * saves it, one filled and one blank is rejected as an error before anything is
 * written. Nothing here drafts or accepts a copilot proposal; see
 * `packages/db/src/queries/relation-types.ts`'s module doc for why that half of #198 is
 * not built.
 */
import { error, fail } from '@sveltejs/kit';
import {
	clearRelationTypeLabel,
	mergeRelationTypes,
	renameRelationType,
	setRelationTypeLabel,
	widenRelationType,
	forkShippedRelationType,
	listRelationTypesForUniverse,
	proposeGmRelationType,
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
import { LOCALES, messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { universeSetupItems } from '#lib/server/universe-setup.ts';
import type { Actions, PageServerLoad } from './$types';
import { overLimit } from '#lib/server/over-limit.ts';
import { MAX_INSTRUCTION_CHARS, MAX_NAME_CHARS } from '#lib/bounds.ts';

async function requireMembership(
	conn: Db,
	universe: string,
	userId: string
): Promise<UniverseAccess> {
	const access = await universeAccessBySlug(conn, universe, userId);
	if (!access) error(404, `No universe named "${universe}"`);
	return access;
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
	if (!locals.user) error(404, `No universe named "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `No universe named "${params.universe}"`);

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

export const actions: Actions = {
	/** LOR-1231: a GM writes a predicate. It is a pending proposal in the same queue the import's
	 * vocabulary questions land in, so nothing joins the catalogue until it is accepted there;
	 * that is the guardrail-1 half. The guardrail-3 half is `why`, which is required and is the
	 * card's evidence. Everything below is parsed, not trusted: the same `validatePredicate` the
	 * form ran, and the accept path, runs again inside `proposeGmRelationType`, and the database
	 * is under both. */
	proposeRelationType: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No universe named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.relations;

		const form = await request.formData();
		const label = String(form.get('label') ?? '').trim();
		const why = String(form.get('why') ?? '').trim();
		const symmetric = form.get('symmetric') === 'on';
		const objectKind = oneOf(OBJECT_KINDS, form.get('objectKind')) ?? 'entity';
		const cardinality = oneOf(CARDINALITIES, form.get('cardinality'));
		const valueType = oneOf(VALUE_TYPES, form.get('valueType'));
		const inverseChoice = String(form.get('inverseOfTypeId') ?? '');
		const refuse = (message: string, status = 400) =>
			fail(status, { action: 'propose' as const, error: message });
		if (label.length === 0) return refuse(t.predicate.labelRequiredError);
		if (why.length === 0) return refuse(t.predicate.whyRequiredError);
		if (!cardinality) return refuse(t.predicate.notAllowedError);
		// A symmetric predicate and a value read the same both ways, so they keep the label.
		const inverseLabel =
			symmetric || objectKind === 'literal' ? label : String(form.get('inverseLabel') ?? '').trim();
		if (inverseLabel.length === 0) return refuse(t.predicate.inverseLabelRequiredError);
		const over =
			overLimit(locals.locale, MAX_NAME_CHARS, label, inverseLabel) ??
			overLimit(locals.locale, MAX_INSTRUCTION_CHARS, why);
		if (over) return refuse(over);

		try {
			await proposeGmRelationType(conn, {
				universeId: access.universe.id,
				userId: locals.user.id,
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
				inverseOfTypeId: UUID.test(inverseChoice) ? inverseChoice : null,
				why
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
		return { action: 'propose' as const, proposedLabel: label };
	},

	renameRelationType: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No universe named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.relations;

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

		try {
			await renameRelationType(conn, access.universe.id, typeId, {
				label: trimmedLabel,
				inverseLabel: trimmedInverse
			});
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

	widenRelationType: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No universe named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.relations;

		const form = await request.formData();
		const typeId = form.get('typeId');
		// Only kinds this universe has: the arrays hold entity kind keys, and a key it does not
		// know would be an allowance nothing could ever match.
		const kinds = await kindCatalogueFor(conn, access.universe.id, locals.locale);
		const addFrom = form
			.getAll('addFrom')
			.filter((v): v is string => typeof v === 'string' && kinds.has(v));
		const addTo = form
			.getAll('addTo')
			.filter((v): v is string => typeof v === 'string' && kinds.has(v));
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
	forkShippedRelationType: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No universe named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.relations;

		const form = await request.formData();
		const typeId = form.get('typeId');
		// Only kinds this universe has: the arrays hold entity kind keys, and a key it does not
		// know would be an allowance nothing could ever match.
		const kinds = await kindCatalogueFor(conn, access.universe.id, locals.locale);
		const addFrom = form
			.getAll('addFrom')
			.filter((v): v is string => typeof v === 'string' && kinds.has(v));
		const addTo = form
			.getAll('addTo')
			.filter((v): v is string => typeof v === 'string' && kinds.has(v));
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

	mergeRelationTypes: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No universe named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.relations;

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
	},

	translateRelationType: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `No universe named "${params.universe}"`);
		const conn = db();
		const access = await requireMembership(conn, params.universe, locals.user.id);
		const t = messages(locals.locale).universe.relations;

		const form = await request.formData();
		const typeId = form.get('typeId');
		if (typeof typeId !== 'string' || typeId.length === 0) {
			return fail(400, {
				action: 'translate' as const,
				typeId: '',
				error: t.translate.notOwnedError
			});
		}

		for (const loc of LOCALES) {
			const label = form.get(`label_${loc}`);
			const inverseLabel = form.get(`inverseLabel_${loc}`);
			const trimmedLabel = typeof label === 'string' ? label.trim() : '';
			const trimmedInverse = typeof inverseLabel === 'string' ? inverseLabel.trim() : '';
			const over = overLimit(locals.locale, MAX_NAME_CHARS, trimmedLabel, trimmedInverse);
			if (over) return fail(400, { action: 'translate' as const, typeId, error: over });

			try {
				if (trimmedLabel.length === 0 && trimmedInverse.length === 0) {
					await clearRelationTypeLabel(conn, access.universe.id, typeId, loc);
					continue;
				}
				if (trimmedLabel.length === 0 || trimmedInverse.length === 0) {
					return fail(400, {
						action: 'translate' as const,
						typeId,
						error: t.translate.incompletePairError
					});
				}
				await setRelationTypeLabel(conn, access.universe.id, typeId, {
					locale: loc,
					label: trimmedLabel,
					inverseLabel: trimmedInverse,
					authorKind: 'human'
				});
			} catch (err) {
				if (err instanceof RelationTypeNotOwnedError) {
					return fail(403, {
						action: 'translate' as const,
						typeId,
						error: t.translate.notOwnedError
					});
				}
				throw err;
			}
		}

		return { action: 'translate' as const, typeId };
	}
};
