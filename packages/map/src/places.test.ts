/** LOR-2235: who is where, from the claims that say it and nothing else. */
import { describe, expect, it } from 'vitest';
import { placesAt } from './places.ts';
import type { LineStyle, MapData } from './types.ts';
import type { Where } from './types.ts';

const AT = 0;
const WITHIN = 1;
/** A GM's own "located in": words, and no more. */
const OWN = 2;

type Link = [
	from: string,
	predicate: number,
	to: string,
	extra?: Partial<MapData['links'][number]>
];

function world(entries: string[], links: Link[]): { map: MapData; i: (name: string) => number } {
	// `p:Inn` is a place, `s:One` a session, anything else a person.
	const kinds = { p: 'place', s: 'session' } as const;
	const names = entries.map((entry) => entry.replace(/^.:/, ''));
	const i = (name: string) => names.indexOf(name);
	const map: MapData = {
		center: 0,
		nodes: entries.map((entry, index) => ({
			id: names[index]!,
			slug: names[index]!,
			name: names[index]!,
			kind: kinds[entry.split(':')[0] as keyof typeof kinds] ?? 'character',
			x: 0,
			y: 0,
			depth: 0,
			since: null,
			cover: null
		})),
		predicates: (['at', 'within', undefined] as Array<Where | undefined>).map((where) => ({
			key: 'located_in',
			label: 'located in',
			where
		})),
		links: links.map(([from, p, to, extra]) => ({
			a: i(from),
			b: i(to),
			p,
			style: 'written',
			read: false,
			byModel: false,
			from: null,
			to: null,
			...extra
		})),
		counts: {},
		whole: true,
		total: entries.length,
		sessions: [],
		dated: []
	};
	return { map, i };
}

/** What was worked out, by name. */
function read(entries: string[], links: Link[], session: number | null = null) {
	const { map } = world(entries, links);
	const { parent, stays, ties, unplaced, places } = placesAt(map, session);
	const name = (index: number) => map.nodes[index]!.name;
	const style = (said: { style: LineStyle }) => (said.style === 'written' ? '' : ` ${said.style}`);
	return {
		places: places.map(name),
		inside: Object.fromEntries(
			[...parent].map(([child, stay]) => [name(child), name(stay.place) + style(stay)])
		),
		ties: ties.map((tie) => `${name(tie.from)} - ${name(tie.place)}${style(tie)}`).sort(),
		at: Object.fromEntries(
			[...stays].map(([node, all]) => [name(node), all.map((s) => name(s.place) + style(s))])
		),
		unplaced: unplaced.map(name)
	};
}

describe('where an entry is', () => {
	it('is where a claim holding at the session says, and moves with it', () => {
		const links: Link[] = [
			['Ann', AT, 'Inn', { to: 2 }],
			['Ann', AT, 'Dock', { from: 3 }]
		];
		const entries = ['p:Inn', 'p:Dock', 'Ann'];
		expect(read(entries, links, 1).at).toEqual({ Ann: ['Inn'] });
		expect(read(entries, links, 3).at).toEqual({ Ann: ['Dock'] });
	});

	it('is both places when two are said at once, and none is picked', () => {
		const entries = ['p:Inn', 'p:Dock', 'Ann'];
		expect(
			read(entries, [
				['Ann', AT, 'Inn'],
				['Ann', AT, 'Dock']
			]).at
		).toEqual({ Ann: ['Inn', 'Dock'] });
	});

	it('keeps how each place is said, so a proposal stays apart from what was written', () => {
		const entries = ['p:Inn', 'p:Dock', 'Ann'];
		expect(
			read(entries, [
				['Ann', AT, 'Dock', { style: 'proposed', byModel: true }],
				['Ann', AT, 'Inn']
			]).at
		).toEqual({ Ann: ['Inn', 'Dock proposed'] });
	});

	it('is not stated without a claim, whatever else links the entry to a place', () => {
		const result = read(['p:Inn', 'Ann', 's:One'], [['Ann', OWN, 'Inn']]);
		expect(result.at).toEqual({});
		expect(result.unplaced).toEqual(['Ann']);
	});

	it('is the inner place when the outer one is named too, unless only a proposal says it', () => {
		const entries = ['p:City', 'p:Inn', 'Ann'];
		const inside: Link = ['Inn', WITHIN, 'City'];
		expect(read(entries, [inside, ['Ann', AT, 'City'], ['Ann', AT, 'Inn']]).at).toEqual({
			Ann: ['Inn']
		});
		expect(
			read(entries, [inside, ['Ann', AT, 'City'], ['Ann', AT, 'Inn', { style: 'proposed' }]]).at
		).toEqual({ Ann: ['City', 'Inn proposed'] });
	});
});

describe('places inside places', () => {
	it('nests by the nearest claim, not by what follows from it', () => {
		const result = read(
			['p:Land', 'p:City', 'p:Inn'],
			[
				['City', WITHIN, 'Land'],
				['Inn', WITHIN, 'City'],
				['Inn', WITHIN, 'Land', { style: 'derived' }]
			]
		);
		expect(result.inside).toEqual({ City: 'Land', Inn: 'City' });
		expect(result.ties).toEqual([]);
	});

	it('nests a proposal only as a proposal', () => {
		expect(
			read(['p:City', 'p:Inn'], [['Inn', WITHIN, 'City', { style: 'proposed' }]]).inside
		).toEqual({ Inn: 'City proposed' });
	});

	it('leaves a place said to be in two places on its own, tied to both', () => {
		const result = read(
			['p:North', 'p:South', 'p:Inn'],
			[
				['Inn', WITHIN, 'North'],
				['Inn', WITHIN, 'South']
			]
		);
		expect(result.inside).toEqual({});
		expect(result.ties).toEqual(['Inn - North', 'Inn - South']);
	});

	it('leaves the places of a ring side by side, each tied, with what is in them still in', () => {
		const result = read(
			['p:A', 'p:B', 'p:C', 'p:Cellar'],
			[
				['A', WITHIN, 'B'],
				['B', WITHIN, 'C'],
				['C', WITHIN, 'A'],
				['Cellar', WITHIN, 'A']
			]
		);
		expect(result.inside).toEqual({ Cellar: 'A' });
		expect(result.ties).toEqual(['A - B', 'B - C', 'C - A']);
	});

	it('keeps what was written when a proposal would close it into a ring', () => {
		const result = read(
			['p:A', 'p:B'],
			[
				['A', WITHIN, 'B'],
				['B', WITHIN, 'A', { style: 'proposed', byModel: true }]
			]
		);
		expect(result.inside).toEqual({ A: 'B' });
		expect(result.ties).toEqual(['B - A proposed']);
	});

	it('takes located in between two places as one inside the other', () => {
		expect(read(['p:City', 'p:Inn'], [['Inn', AT, 'City']]).inside).toEqual({ Inn: 'City' });
	});

	it('has nothing to say in a world with no places', () => {
		expect(read(['Ann', 'Bo'], [['Ann', AT, 'Bo']])).toMatchObject({
			places: [],
			unplaced: ['Ann', 'Bo']
		});
	});
});
