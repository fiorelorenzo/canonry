import type { PropagationWorld } from '../../types.js';

/** The words of one entry in a twin. The name and its other names when the language changes
 * them; the slug, the kind and the relations are the original's. */
export interface TwinEntry {
	name?: string;
	aliases?: string[];
	body: string;
}

export interface TwinCase {
	editSummary: string;
	editedBody: string;
}

/**
 * The same world in other words (LOR-1310): the entries, relations, cases and what a GM would
 * expect to be proposed are the original's, so a difference in the numbers is a difference of
 * language and not of the world. An entry or a case left without words is an error.
 */
export function twinOf(
	original: PropagationWorld,
	words: {
		id: string;
		name: string;
		entries: Record<string, TwinEntry>;
		cases: Record<string, TwinCase>;
	}
): PropagationWorld {
	return {
		id: words.id,
		name: words.name,
		relations: original.relations,
		entities: original.entities.map((entity) => {
			const twin = words.entries[entity.slug];
			if (!twin) throw new Error(`${words.id}: no words for entry ${entity.slug}`);
			return { ...entity, ...twin };
		}),
		cases: original.cases.map((edit) => {
			const twin = words.cases[edit.id];
			if (!twin) throw new Error(`${words.id}: no words for case ${edit.id}`);
			return { ...edit, ...twin };
		})
	};
}
