import { describe, expect, it } from 'vitest';
import {
	derive,
	type DerivedClaim,
	type KindLookup,
	type RulePredicate,
	type StatedClaim
} from './index.js';

// A tavern is a building is a place; a character is a root.
const PARENT: Record<string, string | null> = {
	place: null,
	building: 'place',
	tavern: 'building',
	character: null
};
const kinds: KindLookup = {
	ancestry(key) {
		const chain = [key];
		for (let next = PARENT[key]; next; next = PARENT[next]) chain.push(next);
		return chain;
	}
};

const PART_OF: RulePredicate = {
	id: 'part_of',
	inverseOf: 'contains',
	symmetric: false,
	transitive: true,
	allowedFrom: ['place'],
	allowedTo: ['place']
};
const CONTAINS: RulePredicate = {
	id: 'contains',
	inverseOf: 'part_of',
	symmetric: false,
	transitive: false,
	allowedFrom: ['place'],
	allowedTo: ['place']
};
const ALLY: RulePredicate = {
	id: 'ally',
	inverseOf: 'ally',
	symmetric: true,
	transitive: false,
	allowedFrom: ['character'],
	allowedTo: ['character']
};

let counter = 0;
function claim(
	predicateId: string,
	subjectId: string,
	objectId: string,
	validFrom: number | null = null,
	validTo: number | null = null
): StatedClaim {
	counter += 1;
	return {
		id: `c${String(counter).padStart(3, '0')}`,
		predicateId,
		subjectId,
		objectId,
		validFrom,
		validTo
	};
}

const KIND_OF: Record<string, string> = {
	a: 'place',
	b: 'place',
	c: 'place',
	d: 'place',
	e: 'place',
	inn: 'tavern',
	x: 'character',
	y: 'character',
	z: 'character'
};
const kindOf = (id: string) => KIND_OF[id];

function run(claims: StatedClaim[], predicates = [PART_OF, CONTAINS, ALLY], entityIds?: string[]) {
	return derive({ predicates, claims, kindOf, kinds, ...(entityIds ? { entityIds } : {}) });
}

const says = (d: DerivedClaim) => `${d.subjectId} ${d.predicateId} ${d.objectId} (${d.rule})`;

describe('inverse', () => {
	it('derives the inverse predicate with the premise it stands on and the same interval', () => {
		const stated = claim('part_of', 'b', 'a', 2, 5);
		const { claims } = run([stated]);
		expect(claims).toEqual([
			{
				key: 'contains|a|b|2|5',
				predicateId: 'contains',
				subjectId: 'a',
				objectId: 'b',
				validFrom: 2,
				validTo: 5,
				rule: 'inverse',
				premises: [{ claimId: stated.id }],
				depth: 1
			}
		]);
	});

	it('does not derive what a stated claim already says over the same sessions', () => {
		const { claims } = run([claim('part_of', 'b', 'a', 2, 5), claim('contains', 'a', 'b', 2, 5)]);
		expect(claims.map(says)).toEqual([]);
	});

	it('still derives the part of the interval a stated claim does not cover', () => {
		const { claims } = run([claim('part_of', 'b', 'a'), claim('contains', 'a', 'b', 1, 9)]);
		// the open-ended part_of is wider than contains 1..9, so contains needs its own open claim
		expect(claims.map(says)).toEqual(['a contains b (inverse)']);
	});
});

describe('symmetric', () => {
	it('derives the other direction of a predicate that is its own inverse', () => {
		const stated = claim('ally', 'x', 'y');
		const { claims } = run([stated]);
		expect(claims.map(says)).toEqual(['y ally x (symmetric)']);
		expect(claims[0]!.premises).toEqual([{ claimId: stated.id }]);
	});

	it('is a fixed point: the derived claim does not derive the stated one again', () => {
		const { claims } = run([claim('ally', 'x', 'y'), claim('ally', 'y', 'x')]);
		expect(claims).toEqual([]);
	});
});

describe('transitive', () => {
	it('chains two claims into one whose premises are both of them', () => {
		const ab = claim('part_of', 'a', 'b');
		const bc = claim('part_of', 'b', 'c');
		const { claims } = run([ab, bc], [PART_OF]);
		expect(claims).toHaveLength(1);
		expect(claims[0]).toMatchObject({
			subjectId: 'a',
			objectId: 'c',
			rule: 'transitive',
			depth: 1,
			premises: [{ claimId: ab.id }, { claimId: bc.id }]
		});
	});

	it('closes a long chain with every pair connected, each with a chain that ends in stated claims', () => {
		const { claims } = run(
			[claim('part_of', 'a', 'b'), claim('part_of', 'b', 'c'), claim('part_of', 'c', 'd')],
			[PART_OF]
		);
		expect(claims.map(says).sort()).toEqual([
			'a part_of c (transitive)',
			'a part_of d (transitive)',
			'b part_of d (transitive)'
		]);
		const ad = claims.find((c) => c.objectId === 'd' && c.subjectId === 'a')!;
		expect(ad.depth).toBe(2);
		expect(ad.premises).toEqual([
			{ key: 'part_of|a|c||' },
			expect.objectContaining({ claimId: expect.any(String) })
		]);
		// premises come before what stands on them
		expect(claims.indexOf(claims.find((c) => c.key === 'part_of|a|c||')!)).toBeLessThan(
			claims.indexOf(ad)
		);
	});

	it('ends on a cycle, deriving nothing about an entry and itself', () => {
		const { claims, truncated } = run(
			[claim('part_of', 'a', 'b'), claim('part_of', 'b', 'c'), claim('part_of', 'c', 'a')],
			[PART_OF]
		);
		expect(truncated).toBeNull();
		expect(claims.map(says).sort()).toEqual([
			'a part_of c (transitive)',
			'b part_of a (transitive)',
			'c part_of b (transitive)'
		]);
		expect(claims.every((c) => c.subjectId !== c.objectId)).toBe(true);
	});

	it('is bounded in depth and says so', () => {
		const chain = ['a', 'b', 'c', 'd', 'e'];
		const claims = chain.slice(0, -1).map((id, i) => claim('part_of', id, chain[i + 1]!));
		const result = derive({
			predicates: [PART_OF],
			claims,
			kindOf,
			kinds,
			limits: { maxDepth: 1 }
		});
		expect(result.claims.map(says).sort()).toEqual([
			'a part_of c (transitive)',
			'b part_of d (transitive)',
			'c part_of e (transitive)'
		]);
		expect(result.truncated).toBe('depth');
	});

	it('is bounded in size and says so', () => {
		const chain = ['a', 'b', 'c', 'd', 'e'];
		const claims = chain.slice(0, -1).map((id, i) => claim('part_of', id, chain[i + 1]!));
		const result = derive({
			predicates: [PART_OF],
			claims,
			kindOf,
			kinds,
			limits: { maxDerived: 2 }
		});
		expect(result.claims).toHaveLength(2);
		expect(result.truncated).toBe('size');
	});

	it('derives a transitive claim through an inverse-derived edge', () => {
		// "b contains a" is stated; with "b part_of c" it gives a part_of b by inverse, then a part_of c
		const { claims } = run([claim('contains', 'b', 'a'), claim('part_of', 'b', 'c')]);
		expect(claims.map(says).sort()).toEqual([
			'a part_of b (inverse)',
			'a part_of c (transitive)',
			'c contains a (inverse)',
			'c contains b (inverse)'
		]);
	});
});

describe('depth', () => {
	it('derives every pair by its shortest chain, whatever order the claims were written in', () => {
		const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
		for (let seed = 1; seed <= 100; seed++) {
			let state = seed * 7919;
			const next = (n: number) => {
				state = (state * 1103515245 + 12345) % 2147483648;
				return state % n;
			};
			const edges = new Map<string, string>();
			for (let i = 0; i < 12; i++) {
				const from = names[next(names.length)]!;
				const to = names[next(names.length)]!;
				if (from !== to) edges.set(`${from}>${to}`, to);
			}
			const claims = [...edges.keys()].map((key) => {
				const [from, to] = key.split('>') as [string, string];
				KIND_OF[from] = 'place';
				KIND_OF[to] = 'place';
				return claim('part_of', from, to);
			});
			const out = new Map<string, string[]>();
			for (const key of edges.keys()) {
				const [from, to] = key.split('>') as [string, string];
				(out.get(from) ?? out.set(from, []).get(from)!).push(to);
			}
			// the fewest edges from each entry to each other, breadth first
			const shortest = new Map<string, number>();
			for (const start of names) {
				const seen = new Map([[start, 0]]);
				for (const [node, dist] of seen) {
					for (const to of out.get(node) ?? []) if (!seen.has(to)) seen.set(to, dist + 1);
				}
				for (const [node, dist] of seen) shortest.set(`${start}>${node}`, dist);
			}
			const { claims: derived } = run(claims, [PART_OF]);
			for (const d of derived) {
				expect(d.depth, `${d.subjectId}>${d.objectId} seed ${seed}`).toBe(
					shortest.get(`${d.subjectId}>${d.objectId}`)! - 1
				);
			}
			const wanted = [...shortest].filter(
				([key, dist]) => dist >= 2 && !edges.has(key) && key.split('>')[0] !== key.split('>')[1]
			);
			expect(derived.length, `seed ${seed}`).toBe(wanted.length);
		}
	});
});

describe('intervals', () => {
	it('holds only where every premise does: the intersection', () => {
		const { claims } = run(
			[claim('part_of', 'a', 'b', 1, 6), claim('part_of', 'b', 'c', 4, null)],
			[PART_OF]
		);
		expect(claims).toHaveLength(1);
		expect(claims[0]).toMatchObject({ validFrom: 4, validTo: 6 });
	});

	it('derives nothing when the premises never hold together', () => {
		const { claims } = run(
			[claim('part_of', 'a', 'b', 1, 3), claim('part_of', 'b', 'c', 4, 8)],
			[PART_OF]
		);
		expect(claims).toEqual([]);
	});

	it('keeps one claim per interval a pair is connected over', () => {
		const { claims } = run(
			[
				claim('part_of', 'a', 'b', 1, 3),
				claim('part_of', 'a', 'b', 7, 9),
				claim('part_of', 'b', 'c')
			],
			[PART_OF]
		);
		expect(claims.map((c) => [c.validFrom, c.validTo])).toEqual([
			[1, 3],
			[7, 9]
		]);
	});

	it('does not derive an interval another known claim of the same pair already covers', () => {
		const { claims } = run(
			[
				claim('part_of', 'a', 'c', 1, 9),
				claim('part_of', 'a', 'b', 2, 4),
				claim('part_of', 'b', 'c', 3, 8)
			],
			[PART_OF]
		);
		expect(claims).toEqual([]);
	});
});

describe('kind inheritance', () => {
	it('admits a kind that sits under one the predicate lists', () => {
		// the inn is a tavern, which is a building, which is a place
		const { claims } = run([claim('part_of', 'inn', 'a')]);
		expect(claims.map(says)).toEqual(['a contains inn (inverse)']);
	});

	it('does not derive a claim whose ends the predicate does not admit', () => {
		// ally holds between characters; a place at one end is not admitted
		const { claims } = run([claim('ally', 'x', 'a')]);
		expect(claims).toEqual([]);
	});

	it('does not derive for an entry whose kind is unknown', () => {
		const { claims } = run([claim('part_of', 'ghost', 'a')]);
		expect(claims).toEqual([]);
	});
});

describe('region', () => {
	const everything = [
		claim('part_of', 'a', 'b'),
		claim('part_of', 'b', 'c'),
		claim('ally', 'x', 'y'),
		claim('part_of', 'd', 'e')
	];

	it('derives only around the entries asked about', () => {
		const { claims, region } = run(everything, undefined, ['c']);
		expect([...region].sort()).toEqual(['a', 'b', 'c']);
		expect(claims.map(says).sort()).toEqual(
			[
				'a part_of c (transitive)',
				'b contains a (inverse)',
				'c contains b (inverse)',
				'c contains a (inverse)'
			].sort()
		);
	});

	it('gives for a part of the graph what the whole run gives for it', () => {
		const whole = run(everything).claims;
		const part = run(everything, undefined, ['d']).claims;
		const insideDE = (c: DerivedClaim) => ['d', 'e'].includes(c.subjectId);
		expect(part).toEqual(whole.filter(insideDE));
	});

	it('is the same on every run over the same claims', () => {
		const claims = (input: StatedClaim[]) => run(input).claims;
		expect(claims(everything)).toEqual(claims(everything));
		expect(claims([...everything].reverse())).toEqual(claims(everything));
	});

	it('derives each predicate family over its own region, and covers only what it derived', () => {
		// d and x meet through the faction-like entry f, which both families name
		const bridge = [claim('part_of', 'd', 'e'), claim('ally', 'x', 'y')];
		const result = run(bridge, undefined, ['d']);
		expect([...result.region].sort()).toEqual(['d', 'e']);
		const covers = (predicateId: string, subjectId: string, objectId: string) =>
			result.covers({ predicateId, subjectId, objectId });
		expect(covers('contains', 'e', 'd')).toBe(true);
		expect(covers('part_of', 'd', 'e')).toBe(true);
		expect(covers('ally', 'y', 'x')).toBe(false);
		// a predicate with no rule at all is the save's to judge only where the save touched
		expect(covers('retired', 'd', 'e')).toBe(true);
		expect(covers('retired', 'x', 'y')).toBe(false);
	});

	it('judges only what can reach the change: a leaf added to a chain leaves the rest of it alone', () => {
		const chain = [
			claim('part_of', 'a', 'b'),
			claim('part_of', 'b', 'c'),
			claim('part_of', 'c', 'd'),
			claim('part_of', 'd', 'e')
		];
		const result = run(chain, [PART_OF], ['a']);
		expect(result.claims.map(says).sort()).toEqual([
			'a part_of c (transitive)',
			'a part_of d (transitive)',
			'a part_of e (transitive)'
		]);
		const covers = (subjectId: string, objectId: string) =>
			result.covers({ predicateId: 'part_of', subjectId, objectId });
		expect(covers('a', 'd')).toBe(true);
		expect(covers('b', 'd')).toBe(false);
		// a change in the middle reaches everything below it, and stays above its own end
		const middle = run(chain, [PART_OF], ['c']);
		expect(middle.claims.map(says).sort()).toEqual([
			'a part_of c (transitive)',
			'a part_of d (transitive)',
			'a part_of e (transitive)',
			'b part_of d (transitive)',
			'b part_of e (transitive)',
			'c part_of e (transitive)'
		]);
	});

	it('names an entry with no claims as a region of its own', () => {
		expect([...run(everything, undefined, ['y', 'nobody']).region].sort()).toEqual([
			'nobody',
			'x',
			'y'
		]);
	});
});

describe('what it leaves alone', () => {
	it('reasons over no predicate that has no rule', () => {
		const plain: RulePredicate = {
			id: 'owns',
			inverseOf: null,
			symmetric: false,
			transitive: false,
			allowedFrom: ['character'],
			allowedTo: ['place']
		};
		expect(run([claim('owns', 'x', 'a')], [plain]).claims).toEqual([]);
	});
});
