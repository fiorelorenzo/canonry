import { describe, expect, it } from 'vitest';
import { chainOrder, planChanges, type ChainNode, type DerivedClaim } from './index.js';

const derived = (key: string): DerivedClaim => {
	const [predicateId = '', subjectId = '', objectId = ''] = key.split('|');
	return {
		key,
		predicateId,
		subjectId,
		objectId,
		validFrom: null,
		validTo: null,
		rule: 'inverse',
		premises: [],
		depth: 1
	};
};

describe('planChanges', () => {
	it('inserts what is new, keeps what is stored and removes what is no longer derived', () => {
		const plan = planChanges(
			[
				{ id: 'keep', key: 'p|a|b||' },
				{ id: 'gone', key: 'p|a|c||' }
			],
			[derived('p|a|b||'), derived('p|b|a||')]
		);
		expect(plan.insert.map((c) => c.key)).toEqual(['p|b|a||']);
		expect(plan.keep.map((k) => k.id)).toEqual(['keep']);
		expect(plan.remove).toEqual(['gone']);
	});
});

describe('chainOrder', () => {
	const nodes = new Map<string, ChainNode>([
		['ad', { id: 'ad', rule: 'transitive', premiseIds: ['ac', 'cd'] }],
		['ac', { id: 'ac', rule: 'transitive', premiseIds: ['ab', 'bc'] }]
	]);

	it('reads each claim after its premises, the claim asked about last', () => {
		expect(chainOrder('ad', nodes)).toEqual(['ab', 'bc', 'ac', 'cd', 'ad']);
	});

	it('names a claim once and ends on a cycle', () => {
		const loop = new Map<string, ChainNode>([
			['x', { id: 'x', rule: 'transitive', premiseIds: ['y', 'y'] }],
			['y', { id: 'y', rule: 'inverse', premiseIds: ['x'] }]
		]);
		expect(chainOrder('x', loop)).toEqual(['y', 'x']);
	});
});
