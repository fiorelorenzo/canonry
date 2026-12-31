import { describe, expect, it } from 'vitest';
import { mapChanges } from './changes.ts';
import type { DatedLink } from '@canonry/map';

const link = (
	a: string,
	b: string,
	from: number | null,
	to: number | null,
	style: DatedLink['style'] = 'written'
): DatedLink => ({
	a: { name: a, slug: a },
	b: { name: b, slug: b },
	p: 0,
	style,
	byModel: false,
	from,
	to
});

const dated = [
	link('aldric', 'watch', null, 2),
	link('aldric', 'ledger', 3, null),
	link('ledger', 'aldric', 3, null, 'derived'),
	link('cellar', 'harbour', 3, null, 'derived'),
	link('sennah', 'rat', 1, null)
];
const names = (links: DatedLink[]) => links.map((each) => `${each.a.name} ${each.b.name}`);

describe('mapChanges (LOR-1274)', () => {
	it('names what appears and what disappears between two sessions, either way', () => {
		const forward = mapChanges(dated, 2, 3);
		expect(names(forward.appeared)).toEqual(['aldric ledger', 'cellar harbour']);
		expect(names(forward.disappeared)).toEqual(['aldric watch']);
		const back = mapChanges(dated, 3, 2);
		expect(names(back.appeared)).toEqual(['aldric watch']);
		expect(names(back.disappeared)).toEqual(['aldric ledger', 'cellar harbour']);
	});

	it('says nothing changed where nothing did', () => {
		expect(mapChanges(dated, 4, 6)).toEqual({ appeared: [], disappeared: [] });
	});
});
