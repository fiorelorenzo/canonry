import { describe, expect, it } from 'vitest';
import { MAP_NEIGHBOURS, neighbourhood, STRIP_NEIGHBOURS } from './neighbourhood.ts';

const link = (words: string, style: 'written' | 'derived' = 'written') => ({
	words,
	style,
	read: false
});
const other = (i: number) => ({ id: `id${i}`, slug: `e${i}`, name: `Entry ${i}`, type: 'item' });
const none = { touched: [], answered: false, mentioned: new Set<string>(), session: null };
const always = { validFrom: null, validTo: null };

describe('the links the map beside an entry draws', () => {
	it('is one token per linked entry, with every link it has', () => {
		const { shown, total } = neighbourhood(
			[
				{ other: other(1), link: link('owns'), ...always },
				{ other: other(2), link: link('knows'), ...always },
				{ other: other(1), link: link('lives in'), ...always }
			],
			none
		);
		expect(total).toBe(2);
		expect(shown.map((each) => [each.id, each.links.map((l) => l.words)])).toEqual([
			['id1', ['owns', 'lives in']],
			['id2', ['knows']]
		]);
	});

	it('keeps what the plan and the text name when there are too many to draw', () => {
		const many = Array.from({ length: 200 }, (_, i) => ({
			other: other(i),
			link: link('knows', i < 100 ? 'derived' : 'written'),
			...always
		}));
		const { shown, total } = neighbourhood(many, {
			...none,
			touched: [other(199)],
			mentioned: new Set(['entry 7'])
		});
		expect(total).toBe(200);
		expect(shown).toHaveLength(MAP_NEIGHBOURS);
		expect(shown.slice(0, 3).map((each) => each.id)).toEqual(['id199', 'id7', 'id100']);
	});

	it('draws no link that has ended, or not begun, at the latest session', () => {
		const { shown, total } = neighbourhood(
			[
				{ other: other(1), link: link('member of'), validFrom: null, validTo: 2 },
				{ other: other(2), link: link('owns'), validFrom: 3, validTo: null },
				{ other: other(3), link: link('knows'), validFrom: 6, validTo: null }
			],
			{ ...none, session: 3 }
		);
		expect(total).toBe(1);
		expect(shown.map((each) => each.id)).toEqual(['id2']);
	});

	it('gives a strip four in all, what the save touches first, and counts the rest', () => {
		const relations = [1, 2, 3, 4, 5, 6].map((i) => ({
			other: other(i),
			link: link('knows'),
			...always
		}));
		relations.push({ other: other(6), link: link('owns'), ...always });
		const { shown, named, total, more } = neighbourhood(relations, {
			...none,
			strip: true,
			answered: true,
			// The second is linked, the ninth is not.
			touched: [other(2), other(9)]
		});
		const drawn = new Set([...shown, ...(named ?? [])].map((each) => each.id));
		expect(drawn.size).toBe(STRIP_NEIGHBOURS);
		expect([...drawn]).toEqual(expect.arrayContaining(['id2', 'id9', 'id6']));
		expect(total).toBe(6);
		expect(more).toBe(3);
	});

	it('does not count on a strip what the save names before it has answered', () => {
		const { named, more } = neighbourhood([{ other: other(1), link: link('knows'), ...always }], {
			...none,
			strip: true,
			touched: [other(9)]
		});
		expect(named).toBeNull();
		expect(more).toBe(0);
	});
});
