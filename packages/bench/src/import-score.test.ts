import { describe, expect, it } from 'vitest';
import {
	agreement,
	duplicates,
	goldFromLabels,
	scoreEntries,
	scoreRelations,
	withoutRules,
	type FoundEntry,
	type Gold
} from './import-score.js';
import { labelsSchema } from './labels.js';

const gold: Gold = {
	checkedShare: 1,
	entries: [
		{ name: 'The Salt Guild', aliases: ['Gilda del Sale'], kinds: ['faction'], need: 'must' },
		{ name: 'Ada Neri', aliases: [], kinds: ['character'], need: 'must' },
		{ name: 'Old Mole', aliases: [], kinds: ['place'], need: 'may' },
		{ name: 'House rules', aliases: [], kinds: [], need: 'must_not' }
	],
	relations: [
		{
			subject: 'Ada Neri',
			predicate: 'member_of',
			object: 'The Salt Guild',
			literal: false,
			need: 'must'
		},
		{ subject: 'Ada Neri', predicate: 'status', object: 'exiled', literal: true, need: 'must' },
		{ subject: 'Ada Neri', predicate: 'ally_of', object: 'Old Mole', literal: false, need: 'must' }
	]
};

const found = (name: string, kind = 'character', aliases: string[] = []): FoundEntry => ({
	name,
	kind,
	aliases
});

describe('scoreEntries', () => {
	it('matches by either language and without the article, and counts the wrong ones', () => {
		const score = scoreEntries(
			[
				found('Gilda del Sale', 'faction'),
				found('Salt Guild', 'faction'),
				found('House rules'),
				found('Old Mole', 'item'),
				found('Nobody')
			],
			gold.entries
		);
		expect(score).toMatchObject({ found: 1, missed: 1, wrong: 3, recall: 0.5, precision: 0.4 });
		expect(score.kindRight).toBe(0.5);
	});
});

describe('withoutRules', () => {
	it('leaves out only the wrong entries whose every source is a rules page', () => {
		const score = scoreEntries(
			[found('Ada Neri'), found('Backpack'), found('House rules'), found('Nobody'), found('Torch')],
			gold.entries
		);
		const rules = new Set(['prices']);
		const sources = [['prices'], ['prices'], ['prices', 'prices'], ['prices', 'town'], []];
		expect(withoutRules(score, sources, rules)).toEqual({
			wrongOnRules: 2,
			precisionOffRules: 1 / 3
		});
	});
});

describe('scoreRelations', () => {
	it('excuses a tie between an otherTies pair, unless the text denies it or labels the pair', () => {
		const tie = (subject: string, predicate: string, object: string) => ({
			subject,
			predicate,
			object,
			literal: false
		});
		const relations = scoreRelations(
			[
				tie('Old Mole', 'part_of', 'The Salt Guild'),
				tie('Old Mole', 'ally_of', 'The Salt Guild'),
				tie('The Salt Guild', 'member_of', 'Ada Neri')
			],
			{
				...gold,
				otherTies: [
					{ subject: 'The Salt Guild', object: 'Old Mole', denies: ['ally_of'] },
					{ subject: 'Ada Neri', object: 'The Salt Guild', denies: [] }
				]
			}
		);
		expect(relations).toMatchObject({ precision: 0, relations: 2, unjudged: 1 });
	});

	it('holds a relation to its ends and its predicate, and counts values apart', () => {
		const relations = scoreRelations(
			[
				{ subject: 'Ada Neri', predicate: 'member_of', object: 'Gilda del Sale', literal: false },
				{ subject: 'Ada Neri', predicate: 'status', object: 'Exiled since spring', literal: true },
				{ subject: 'The Salt Guild', predicate: 'member_of', object: 'Ada Neri', literal: false },
				{ subject: 'Old Mole', predicate: 'ally_of', object: 'Ada Neri', literal: false }
			],
			gold
		);
		expect(relations).toEqual({
			recall: 1,
			precision: 2 / 3,
			mustRelations: 2,
			relations: 3,
			unjudged: 0,
			factsLabelled: 1,
			factsFound: 1
		});
	});
});

describe('duplicates and agreement', () => {
	it('counts a name that is another entry’s, and not an alias two entries share', () => {
		const entries = [
			found('Ada'),
			found('Bo', 'character', ['ada']),
			found('Cy', 'character', ['the captain']),
			found('Di', 'character', ['the captain'])
		];
		expect(duplicates(entries)).toBe(1);
	});

	it('is what every pair found out of what either did', () => {
		expect(agreement([new Set(['a', 'b']), new Set(['a', 'b']), new Set(['a'])])).toBeCloseTo(
			2 / 3
		);
		expect(agreement([new Set(['a'])])).toBeNull();
	});
});

describe('goldFromLabels', () => {
	it('keeps what is on the pages an export holds', () => {
		const label = { status: 'draft' as const, by: 'x' };
		const labels = labelsSchema.parse({
			version: 1,
			corpus: 'c',
			entries: [
				{ name: 'A', kinds: ['place'], pages: ['one', 'two'], need: 'must', ...label },
				{ name: 'B', kinds: ['place'], pages: ['three'], need: 'must', ...label },
				{ name: 'C', kinds: ['place'], mentions: ['two'], need: 'must', ...label }
			]
		});
		const narrowed = goldFromLabels(labels, new Set(['two'])).entries;
		expect(narrowed.map((e) => [e.name, e.need])).toEqual([
			['A', 'must'],
			['C', 'may']
		]);
	});
});
