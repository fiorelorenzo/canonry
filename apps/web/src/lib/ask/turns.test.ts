import { describe, expect, it } from 'vitest';
import {
	buildHistory,
	cardsByTurn,
	keptSource,
	liveSource,
	turnFromKept,
	withOutcome
} from './turns.ts';

const row = {
	id: 'k1',
	question: 'Who was Aldric?',
	detailLevel: 'normal' as const,
	answer: 'The captain.',
	preview: 'The captain.',
	keptAt: '2026-12-01T10:00:00.000Z',
	generated: true,
	loss: null,
	sources: [
		{
			kind: 'own_canon' as const,
			entity: { name: 'Aldric Vane', slug: 'aldric-vane' },
			statement: 'He led the [[Valdoria Watch]].'
		},
		{ kind: 'own_canon' as const, entity: null, statement: 'Gone.' }
	]
};

describe('a source, live or kept', () => {
	it('reads the same: the sentence without its mention marks, and where it opens', () => {
		const live = liveSource(
			{
				kind: 'own_canon',
				entityId: 'e1',
				entityName: 'Aldric Vane',
				entitySlug: 'aldric-vane',
				statement: 'He led the [[Valdoria Watch]].'
			} as never,
			0
		);
		const kept = keptSource(row.sources[0]!, 0);
		for (const source of [live, kept]) {
			expect(source.statement).toBe('He led the Valdoria Watch.');
			expect(source.name).toBe('Aldric Vane');
			expect(source.slug).toBe('aldric-vane');
		}
	});

	it('names no entry for a source whose entry is gone', () => {
		expect(keptSource(row.sources[1]!, 1)).toMatchObject({ name: null, slug: null });
	});
});

describe('a kept turn taken up again', () => {
	it('is settled, already kept, and still carries its sources', () => {
		const turn = turnFromKept(row);
		expect(turn).toMatchObject({ asking: false, answer: 'The captain.' });
		expect(turn.record).toHaveLength(2);
	});
});

describe('what the next question is told of the conversation', () => {
	const turns = [1, 2, 3, 4].map((n) => ({ question: `q${n}`, answer: n === 4 ? '' : `a${n}` }));

	it('is the last six lines at most, oldest first, without a missing answer', () => {
		expect(buildHistory(turns).map((entry) => entry.text)).toEqual([
			'a1',
			'q2',
			'a2',
			'q3',
			'a3',
			'q4'
		]);
	});
});

describe('the credit of an outside source', () => {
	it('names its licence once, though the attribution already does', () => {
		const source = {
			kind: 'indexed' as const,
			pageTitle: 'Bells',
			url: 'https://wiki.example.com/Bells',
			statement: 'Bells ring in the fog.',
			attribution: 'Harbour Wiki, CC BY-SA 3.0',
			licence: 'CC BY-SA 3.0'
		};
		expect(keptSource(source, 0).credit).toBe('Harbour Wiki, CC BY-SA 3.0');
		expect(keptSource({ ...source, attribution: 'Harbour Wiki' }, 0).credit).toBe(
			'Harbour Wiki, CC BY-SA 3.0'
		);
	});
});

describe('a proposal asked for again in a later turn', () => {
	it('keeps its one card where it first appeared', () => {
		const proposal = (proposalId: string) => ({
			proposalId,
			planId: null,
			kind: 'update' as const,
			redirected: false,
			entityName: 'Cairnmouth',
			entitySlug: 'cairnmouth',
			summary: 'x'
		});
		const cards = cardsByTurn([
			{ id: 't1', proposals: [proposal('p1')] },
			{ id: 't2', proposals: [proposal('p1'), proposal('p2')] }
		]);

		expect(cards.get('t1')!.fresh.map((p) => p.proposalId)).toEqual(['p1']);
		expect(cards.get('t2')!.fresh.map((p) => p.proposalId)).toEqual(['p2']);
		expect(cards.get('t2')!.again.map((p) => p.proposalId)).toEqual(['p1']);
	});
});

describe('a card decided under its answer', () => {
	const cards = [
		{ id: 'p1', outcome: 'pending' },
		{ id: 'p2', outcome: 'pending' }
	];

	it('stays decided when another card arrives, and undecided again after an undo', () => {
		const accepted = withOutcome(cards, 'accept', 'p1');
		expect(accepted.map((card) => card.outcome)).toEqual(['accepted', 'pending']);
		expect(withOutcome(accepted, 'reject', 'p2').map((card) => card.outcome)).toEqual([
			'accepted',
			'rejected'
		]);
		expect(withOutcome(accepted, 'undo', 'p1').map((card) => card.outcome)).toEqual([
			'pending',
			'pending'
		]);
	});
});
