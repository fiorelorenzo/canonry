/**
 * #192: the shapes `relations/+page.server.ts`'s three actions return and the
 * dialogs in this directory read back, kept in one place rather than inferred per dialog
 * from the route's generated `ActionData` - a leaf component under `#lib/components`
 * has no `./$types` of its own to import, and duplicating this shape per dialog would
 * let them drift.
 */
export interface RenameActionResult {
	action: 'rename';
	typeId: string;
	error?: string;
}

export interface WidenActionResult {
	action: 'widen';
	typeId: string;
	error?: string;
}

/** Issue #648: `forkShippedRelationType`'s own result. `createdLabel` is set only on
 * success, and is what the catalogue shows afterwards: the fork writes nothing to canon,
 * so a GM who came here from a refused accept has to be told where to go back to. */
export interface ForkActionResult {
	action: 'fork';
	typeId: string;
	error?: string;
	createdLabel?: string;
}

export interface MergeActionResult {
	action: 'merge';
	error?: string;
	movedCount?: number;
	dedupedCount?: number;
	intoLabel?: string;
	/** #196: the merge target's key, alongside the already-returned `intoLabel` fallback -
	 * `movedToast` needs it to show a shipped target's word translated rather than the
	 * raw stored English the server action reads off the row. */
	intoKey?: string;
}

/** #198: the catalogue page's translate form, one submit covering every shipped
 * locale's field pair for one type at once (unlike rename/widen/merge, there is no
 * per-locale `typeId` disambiguation needed beyond the one already carried here - the
 * dialog only ever has one type open at a time). */
export interface TranslateActionResult {
	action: 'translate';
	typeId: string;
	error?: string;
}

/** LOR-1231: `proposeRelationType`'s result. Success carries the label the proposal was
 * written under, which is all the catalogue needs to say that nothing is in it yet; a refusal
 * carries one sentence, and the contradictions by code when that is what it was. */
export interface ProposeActionResult {
	action: 'propose';
	error?: string;
	proposedLabel?: string;
}

export type RelationCatalogueFormResult =
	| ProposeActionResult
	| RenameActionResult
	| WidenActionResult
	| ForkActionResult
	| MergeActionResult
	| TranslateActionResult;

/**
 * The word a relation takes on the side it is being read from: `direction` is `from` when the
 * entry the row is about is the claim's subject, `to` when it is the object. The i18n bundle by
 * `key` first (the shipped predicates), else `label`, which every query has already resolved for
 * that side and the interface locale (a universe's own predicate).
 */
export function relationWord(
	lookup: (key: string) => { label: string; inverseLabel: string } | undefined,
	relation: { key: string; direction: 'from' | 'to'; label: string }
): string {
	return (
		lookup(relation.key)?.[relation.direction === 'from' ? 'label' : 'inverseLabel'] ??
		relation.label
	);
}

/** #196 (decision L1): the settings catalogue table and its rename/widen/merge dialogs
 * all show the same two columns - a shipped type's label and inverse label - and all
 * need the same fallback chain: the i18n bundle by `key` first (the shipped ten), then
 * #198's saved translation for `locale` (a universe's own type only - `row.labels` is
 * structurally `null` for a shipped row, per the migration's
 * `relation_type_label_owned_only_trigger`), then the stored text as authored. One
 * place for that chain so the five call sites cannot drift on which field wins. */
export function relationTypeDisplayLabel(
	row: {
		key: string;
		label: string;
		labels?: Record<string, { label: string; inverseLabel: string }> | null;
	},
	lookup: (key: string) => { label: string; inverseLabel: string } | undefined,
	locale: string
): string {
	return lookup(row.key)?.label ?? row.labels?.[locale]?.label ?? row.label;
}

export function relationTypeDisplayInverseLabel(
	row: {
		key: string;
		inverseLabel: string;
		labels?: Record<string, { label: string; inverseLabel: string }> | null;
	},
	lookup: (key: string) => { label: string; inverseLabel: string } | undefined,
	locale: string
): string {
	return lookup(row.key)?.inverseLabel ?? row.labels?.[locale]?.inverseLabel ?? row.inverseLabel;
}
