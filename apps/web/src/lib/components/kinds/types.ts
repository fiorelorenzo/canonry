/**
 * LOR-1230: what `kinds/+page.server.ts`'s three actions return and the dialogs in this
 * directory read back, kept in one place for the reason `relations/types.ts` is: a leaf
 * component under `#lib/components` has no `./$types` of its own to import.
 */
import type { EntityKindKey, ShippedEntityKind } from '@canonry/db/schema';

export interface KindRowView {
	id: string;
	key: EntityKindKey;
	label: string;
	parentKey: EntityKindKey | null;
	rootKey: ShippedEntityKind;
	shipped: boolean;
	/** Entries of exactly this kind. */
	usageCount: number;
	/** Pending proposals that name this kind, which block deleting it. */
	pendingProposalCount: number;
	/** Kinds sitting directly under this one. */
	childCount: number;
	/** The kind's own per-language names, by locale. Null for a shipped kind and for an own
	 * kind nobody worded in another language. */
	labels: Record<string, string> | null;
}

export interface AddKindResult {
	action: 'add';
	error?: string;
	createdLabel?: string;
}

export interface EditKindResult {
	action: 'edit';
	kindId: string;
	error?: string;
}

export interface DeleteKindResult {
	action: 'delete';
	kindId: string;
	error?: string;
}

export type KindCatalogueFormResult = AddKindResult | EditKindResult | DeleteKindResult;
