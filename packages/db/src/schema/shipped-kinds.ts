/** The shipped kinds and the rules of the kind hierarchy, free of any database import. */

/** The six kinds Canonry ships, with the ids migration 0001 gives them. They are the old
 * `entity_type` enum's values, and a fixed id per row is what lets a seed, a fixture or a
 * caller that only knows "a place" write one without a lookup; a test asserts the
 * migration's rows and this list never drift. The English `label` is what the row stores
 * (as `relation_type`'s shipped rows do); what a GM reads comes from the i18n bundle. */
export const SHIPPED_ENTITY_KINDS = [
	{ key: 'character', id: '00000000-0000-4000-8000-000000000101', label: 'Character' },
	{ key: 'place', id: '00000000-0000-4000-8000-000000000102', label: 'Place' },
	{ key: 'faction', id: '00000000-0000-4000-8000-000000000103', label: 'Faction' },
	{ key: 'item', id: '00000000-0000-4000-8000-000000000104', label: 'Item' },
	{ key: 'event', id: '00000000-0000-4000-8000-000000000105', label: 'Event' },
	{ key: 'session', id: '00000000-0000-4000-8000-000000000106', label: 'Session' }
] as const;

export type ShippedEntityKind = (typeof SHIPPED_ENTITY_KINDS)[number]['key'];

export const SHIPPED_ENTITY_KIND_KEYS: readonly ShippedEntityKind[] = SHIPPED_ENTITY_KINDS.map(
	(kind) => kind.key
);

export const SHIPPED_ENTITY_KIND_ID: Readonly<Record<ShippedEntityKind, string>> =
	Object.fromEntries(SHIPPED_ENTITY_KINDS.map((kind) => [kind.key, kind.id])) as Record<
		ShippedEntityKind,
		string
	>;

export function isShippedEntityKind(key: string): key is ShippedEntityKind {
	return (SHIPPED_ENTITY_KIND_KEYS as readonly string[]).includes(key);
}

/** An entity kind's `key`: one of the six shipped ones or a universe's own. A plain
 * string on purpose, since the set is data now; narrow with `isShippedEntityKind`. */
export type EntityKindKey = string;

/** What the hierarchy needs of one kind. `parentKey` is null for a shipped root. */
export interface EntityKindNode {
	key: EntityKindKey;
	parentKey: EntityKindKey | null;
}

/** The kind hierarchy of one universe (the shipped six plus its own kinds), read once and
 * asked many questions. Pure and free of any database type, so the web client can build
 * it from a loaded catalogue the same way a query does: "is a tavern a place", "which
 * shipped kind does this one render as", "which kinds does filtering by place include". */
export interface EntityKindIndex {
	has(key: EntityKindKey): boolean;
	/** The kind itself first, then each ancestor up to its shipped root. An unknown key is
	 * its own whole ancestry rather than an error, because a stale key in an old payload
	 * has to degrade to "only matches itself", not throw. */
	ancestry(key: EntityKindKey): EntityKindKey[];
	/** The shipped kind at the top of `key`'s ancestry, or null when `key` is unknown. */
	rootKey(key: EntityKindKey): ShippedEntityKind | null;
	/** True when `key` is `ancestorKey` or sits anywhere below it. */
	isUnder(key: EntityKindKey, ancestorKey: EntityKindKey): boolean;
	/** `key` and every kind below it, in catalogue order. */
	subtree(key: EntityKindKey): EntityKindKey[];
}

export function buildEntityKindIndex(nodes: readonly EntityKindNode[]): EntityKindIndex {
	const parentOf = new Map(nodes.map((node) => [node.key, node.parentKey]));
	const ancestry = (key: EntityKindKey): EntityKindKey[] => {
		const chain: EntityKindKey[] = [key];
		let current = parentOf.get(key) ?? null;
		// The parent of a row never changes (`entity_kind_scope_trigger`), so a cycle cannot
		// exist; the bound is for a hand-built input, not for the database.
		while (current !== null && chain.length <= nodes.length) {
			chain.push(current);
			current = parentOf.get(current) ?? null;
		}
		return chain;
	};
	return {
		has: (key) => parentOf.has(key),
		ancestry,
		rootKey(key) {
			if (!parentOf.has(key)) return null;
			const root = ancestry(key).at(-1);
			return root !== undefined && isShippedEntityKind(root) ? root : null;
		},
		isUnder: (key, ancestorKey) => ancestry(key).includes(ancestorKey),
		subtree: (key) => nodes.filter((node) => ancestry(node.key).includes(key)).map((n) => n.key)
	};
}

/** Whether a relation type's `allowed_from`/`allowed_to` admits an entry of `kindKey`: the
 * kind itself or any of its ancestors being listed is enough, so a type that admits
 * `place` admits a tavern without every descendant being written into the array. */
export function entityKindAdmitted(
	allowed: readonly EntityKindKey[],
	kindKey: EntityKindKey,
	index: EntityKindIndex
): boolean {
	return index.ancestry(kindKey).some((key) => allowed.includes(key));
}
