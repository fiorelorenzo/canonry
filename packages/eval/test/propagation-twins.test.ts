import { entriesNamed } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { propagationWorlds } from '../src/propagation/corpus/index.js';
import { propagationTwins } from '../src/propagation/corpus/twins/index.js';
import type { PropagationWorld } from '../src/propagation/types.js';

/** The entries a text links, by slug, as a mention resolves: by name or alias, a leading article
 * aside. A link to no entry is kept as written. */
function linked(world: PropagationWorld, text: string): string[] {
	const entries = world.entities.map((e) => ({
		slug: e.slug,
		name: e.name,
		aliases: (e.aliases ?? []).map((alias) => ({ text: alias, language: null }))
	}));
	const links = Array.from(text.matchAll(/\[\[([^\]\n]+)\]\]/g), ([, written]) => {
		const [entry, ...others] = entriesNamed(entries, written!);
		return entry && others.length === 0 ? entry.slug : written!;
	});
	return [...new Set(links)].sort();
}

describe('the propagation twins', () => {
	it('are the Italian and the mixed twin of every world', () => {
		expect(propagationTwins.map((w) => w.id)).toEqual(
			propagationWorlds.flatMap((w) => [`${w.id}-it`, `${w.id}-mixed`])
		);
	});

	it('link the same entries from every entry and edit as the world they are twins of', () => {
		for (const [at, twin] of propagationTwins.entries()) {
			const original = propagationWorlds[Math.floor(at / 2)]!;
			for (const entity of original.entities) {
				const same = twin.entities.find((e) => e.slug === entity.slug)!;
				expect(same.body, `${twin.id}/${entity.slug}`).not.toBe(entity.body);
				expect(linked(twin, same.body), `${twin.id}/${entity.slug}`).toEqual(
					linked(original, entity.body)
				);
			}
			for (const edit of original.cases) {
				const same = twin.cases.find((c) => c.id === edit.id)!;
				expect(linked(twin, same.editedBody), `${twin.id}/${edit.id}`).toEqual(
					linked(original, edit.editedBody)
				);
			}
		}
	});
});
