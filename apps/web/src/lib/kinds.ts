/**
 * LOR-1230: the entity kind catalogue as the web layer reads it. The server loads the
 * universe's kinds once (`listEntityKindsForUniverse`) and hands the page a plain list of
 * `KindView`s; everything below turns that list into the three answers a surface needs about
 * an entry's `type` key: what to call it, which shipped kind it renders as, and what it
 * belongs to when the GM filters.
 *
 * A GM's own kind always sits under another one, so it needs no icon, colour or cover shape
 * of its own: it renders as its shipped ancestor (`rootKey`), which is what keeps "its
 * entries render like the shipped kinds" true without a second table to keep in step with
 * `COVER_ASPECT_RATIO`. Only the label is its own.
 *
 * No `@canonry/db` runtime beyond `@canonry/db/schema`'s pure helpers, so a component can
 * import this.
 */
import {
	buildEntityKindIndex,
	entityKindAdmitted,
	isShippedEntityKind,
	SHIPPED_ENTITY_KIND_KEYS,
	type EntityKindIndex,
	type EntityKindKey,
	type ShippedEntityKind
} from '@canonry/db/schema';

/** One kind, in the shape that crosses from a `+layout.server.ts` to a page. */
export interface KindView {
	key: EntityKindKey;
	/** The label as authored. A shipped kind's is the English one the row stores; a screen
	 * reads the i18n bundle for it instead (`KindCatalogue.label`). */
	label: string;
	/** A GM's own reading of the kind per locale, absent for a shipped kind and for an own
	 * kind nobody translated. */
	labels: Record<string, string> | null;
	parentKey: EntityKindKey | null;
	rootKey: ShippedEntityKind;
	shipped: boolean;
	/** Entries of exactly this kind. */
	usageCount: number;
}

/** What `listEntityKindsForUniverse` returns, narrowed to what the page needs. */
export function toKindViews(
	rows: readonly {
		key: string;
		label: string;
		labels: Record<string, { label: string }> | null;
		parentKey: string | null;
		rootKey: ShippedEntityKind;
		universeId: string | null;
		usageCount: number;
	}[]
): KindView[] {
	return rows.map((row) => ({
		key: row.key,
		label: row.label,
		labels: row.labels
			? Object.fromEntries(Object.entries(row.labels).map(([locale, v]) => [locale, v.label]))
			: null,
		parentKey: row.parentKey,
		rootKey: row.rootKey,
		shipped: row.universeId === null,
		usageCount: row.usageCount
	}));
}

/** The chip and picker order of the shipped kinds: the order `TypeFilterRow` has always
 * drawn them in. `session` is left out on purpose, for the reason that file gives: it has
 * no create path in the product, so it earns no chip and no option, and still shows under
 * "All" and through search. */
export const BROWSABLE_ROOTS: readonly ShippedEntityKind[] = [
	'character',
	'place',
	'faction',
	'event',
	'item'
];

/** The root a key that is not in the catalogue renders as. Reached only by a stale key in
 * an old payload, where "an item" is the neutral reading: portrait-shaped, no hue. */
const UNKNOWN_KIND_ROOT: ShippedEntityKind = 'item';

/** The six shipped kinds as views, for a page that is not inside any universe and so has no
 * catalogue of its own to load. */
export function shippedKindViews(): KindView[] {
	return SHIPPED_ENTITY_KIND_KEYS.map((key) => ({
		key,
		label: key,
		labels: null,
		parentKey: null,
		rootKey: key,
		shipped: true,
		usageCount: 0
	}));
}

/** Reads the `kinds` a universe layout put on `page.data`, which the root layout can only
 * see as `unknown`. A route outside any universe has none and reads the shipped six. */
export function kindViewsFromPageData(data: unknown): KindView[] {
	const kinds = (data as { kinds?: unknown } | null)?.kinds;
	return Array.isArray(kinds) && kinds.length > 0 ? (kinds as KindView[]) : shippedKindViews();
}

export class KindCatalogue {
	readonly views: readonly KindView[];
	readonly locale: string;
	private readonly byKey: Map<EntityKindKey, KindView>;
	private readonly index: EntityKindIndex;

	constructor(views: readonly KindView[], locale: string) {
		this.views = views;
		this.locale = locale;
		this.byKey = new Map(views.map((view) => [view.key, view]));
		this.index = buildEntityKindIndex(views);
	}

	has(key: EntityKindKey): boolean {
		return this.byKey.has(key);
	}

	/** The shipped kind `key` renders as: itself for a shipped kind, its ancestor for a
	 * GM's own. */
	root(key: EntityKindKey): ShippedEntityKind {
		if (isShippedEntityKind(key)) return key;
		return this.byKey.get(key)?.rootKey ?? UNKNOWN_KIND_ROOT;
	}

	/** Whether a relation type whose `allowed_from`/`allowed_to` is `allowed` admits an entry
	 * of kind `key`: the kind or any kind above it being listed is enough, the same reading
	 * the accept path applies (`entityKindAdmitted`). */
	admits(allowed: readonly EntityKindKey[], key: EntityKindKey): boolean {
		return entityKindAdmitted(allowed, key, this.index);
	}

	/** Every kind a universe has, in tree order: what a relation type's picker offers. */
	allKeys(): EntityKindKey[] {
		return this.views.map((view) => view.key);
	}

	/** Whether `key` is `ancestorKey` or sits anywhere below it. */
	isUnder(key: EntityKindKey, ancestorKey: EntityKindKey): boolean {
		return this.index.isUnder(key, ancestorKey);
	}

	/** What a screen calls a kind. A shipped kind's name comes from the i18n bundle, which
	 * each surface passes as `shippedLabel` because the bundle spells the same six words
	 * with different capitals per surface; a GM's own is read in the interface locale when
	 * they translated it and as authored when they did not (SPEC.md §17 rule 3). A key the
	 * catalogue does not know is shown as itself rather than dropped. */
	label(key: EntityKindKey, shippedLabel: (key: string) => string): string {
		if (isShippedEntityKind(key)) return shippedLabel(key);
		const view = this.byKey.get(key);
		if (!view) return key;
		return view.labels?.[this.locale] ?? view.label;
	}

	/** A kind's own label with the kind it sits under, for a picker where "Tavern" alone
	 * does not say where it belongs. */
	labelWithParent(key: EntityKindKey, shippedLabel: (key: string) => string): string {
		const view = this.byKey.get(key);
		const parent = view?.parentKey;
		const own = this.label(key, shippedLabel);
		return parent ? `${own} (${this.label(parent, shippedLabel)})` : own;
	}

	/** The kinds an entry can be created as and filtered by: the five browsable shipped
	 * kinds in their chip order, each followed by the GM's own kinds below it, in the
	 * catalogue's tree order. */
	browsable(): KindView[] {
		const position = (view: KindView): number => BROWSABLE_ROOTS.indexOf(view.rootKey);
		return this.views
			.map((view, order) => ({ view, order }))
			.filter(({ view }) => position(view) >= 0)
			.sort((a, b) => position(a.view) - position(b.view) || a.order - b.order)
			.map(({ view }) => view);
	}

	isBrowsable(key: string | null | undefined): key is EntityKindKey {
		return typeof key === 'string' && this.browsable().some((view) => view.key === key);
	}

	/** Entry counts per kind with each kind's descendants rolled in, which is what a filter
	 * chip counts because filtering by a kind includes everything below it. `exact` is the
	 * per-key count `entityCountsByType` returns. */
	rollUp(exact: Readonly<Record<EntityKindKey, number>>): Record<EntityKindKey, number> {
		const out: Record<EntityKindKey, number> = {};
		for (const view of this.views) {
			out[view.key] = this.index
				.subtree(view.key)
				.reduce((sum, key) => sum + (exact[key] ?? 0), 0);
		}
		return out;
	}
}
