import { describe, expect, it } from 'vitest';
import { CHANGES, ENTRIES, LINKS, OPENING, OPENING_SESSION, placeAt, WITHIN } from './world.ts';

/** The entries one link from `id` at the opening's session, containment and stays included. */
function beside(id: string): string[] {
	const links: [string, string][] = [
		...LINKS.filter(([, , since]) => since <= OPENING_SESSION).map(
			([a, b]) => [a, b] as [string, string]
		),
		...WITHIN,
		...ENTRIES.flatMap((each) => {
			const place = placeAt(each, OPENING_SESSION);
			return place ? [[each.id, place] as [string, string]] : [];
		})
	];
	return links.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
}

describe('the example world', () => {
	it('lights, for each change, only entries its wave reaches and the map shows', () => {
		for (const change of CHANGES) {
			const reached = new Set(beside(change.from).flatMap((near) => [near, ...beside(near)]));
			for (const id of change.touched) {
				expect(reached, `${change.key} reaches ${id}`).toContain(id);
				expect(OPENING, `${id} is on the map`).toContain(id);
			}
			for (const { entry } of change.proposals) expect(change.touched).toContain(entry);
		}
	});
});
