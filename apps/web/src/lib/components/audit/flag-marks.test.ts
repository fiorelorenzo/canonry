/**
 * LOR-1276, the rest of RD15: which sentences of an entry wear the mark, and what the mark is in
 * the rendered text.
 */
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '#lib/markdown.ts';
import { drawMarks, flaggedSentences, insertMarks } from './flag-marks.ts';
import type { FlagSide, FlagView } from './flag-view.js';

const side = (
	quote: string | null,
	entitySlug = 'vane',
	entityName = 'Aldric Vane',
	quoteAt: number | null = null
): FlagSide => ({
	key: `${entitySlug}:${quote}`,
	entityName,
	entitySlug,
	quote,
	quoteAt,
	line: null,
	saidBy: null,
	readingClaimId: null
});
const flag = (id: string, ...sides: FlagSide[]): FlagView => ({
	id,
	source: 'rules',
	reason: 'r',
	sides,
	entries: []
});
const elsewhere = side('He led the watch in the second frost.', 'cairnmouth', 'Cairnmouth');
const marked = (body: string, flags: FlagView[]) =>
	flaggedSentences(body, 'vane', flags).map((mark) => ({
		text: mark.parts.map((part) => body.slice(part.start, part.end)).join('|'),
		flags: mark.flags
	}));

describe('flaggedSentences', () => {
	const dismissed = flag('f1', side('Dismissed from the watch in the thaw.'), elsewhere);

	it('marks the sentence this entry is quoted for, and names the other entry', () => {
		const body = 'He drinks alone. Dismissed from the watch in the thaw. He waits.';
		expect(marked(body, [dismissed])).toEqual([
			{
				text: 'Dismissed from the watch in the thaw.',
				flags: [{ id: 'f1', against: { kind: 'entry', name: 'Cairnmouth' } }]
			}
		]);
		// The other entry's sentence is not this entry's to mark, even if it were written here.
		expect(marked('He led the watch in the second frost.', [dismissed])).toEqual([]);
	});

	it('draws nothing once the sentence says something else', () => {
		for (const body of [
			'Dismissed from the watch in the spring thaw.',
			'He was never Dismissed from the watch in the thaw.',
			'Dismissed from the watch in the thaw, or so they say.',
			'He drinks alone.'
		]) {
			expect(marked(body, [dismissed]), body).toEqual([]);
		}
	});

	it('finds the sentence however it is wrapped and linked, and past the marker of its line', () => {
		const body = 'Notes:\n\n- Dismissed from the\n  [[watch]] in the thaw.\n\nOther.';
		expect(marked(body, [dismissed]).map((mark) => mark.text)).toEqual([
			'Dismissed from the\n  [[watch]] in the thaw.'
		]);
	});

	it('puts two flags on one sentence into one mark, each still its own', () => {
		const sentence = 'Dismissed from the watch in the thaw.';
		const flags = [
			dismissed,
			flag('f2', side(sentence), side('He still commands it.')),
			// Both claims come from the one sentence.
			flag('f3', side(sentence), side(sentence))
		];
		expect(marked(`${sentence} He still commands it.`, flags)).toEqual([
			{
				text: sentence,
				flags: [
					{ id: 'f1', against: { kind: 'entry', name: 'Cairnmouth' } },
					{ id: 'f2', against: { kind: 'here' } },
					{ id: 'f3', against: { kind: 'itself' } }
				]
			},
			{
				text: 'He still commands it.',
				flags: [{ id: 'f2', against: { kind: 'here' } }]
			}
		]);
	});
});

describe('what the link says', () => {
	const against = (...sides: FlagSide[]) =>
		marked('Leads the Watch.', [flag('f', ...sides)])[0]!.flags[0]!.against;
	const here = side('Leads the Watch.');

	it('names the other entry even when both say the same words', () => {
		expect(against(here, side('Leads the Watch.', 'iselde', 'Iselde Wrenn'))).toEqual({
			kind: 'entry',
			name: 'Iselde Wrenn'
		});
	});

	it('calls a claim with no sentence a record, never a sentence', () => {
		expect(against(here, side(null, 'watch', 'The Watch'))).toEqual({
			kind: 'record',
			name: 'The Watch'
		});
		expect(against(here, side(null))).toEqual({ kind: 'record', name: 'Aldric Vane' });
	});
});

describe('where the mark sits', () => {
	it('tints every item of a list the splitter reads as one sentence, the links after the last', () => {
		const body = '- Keeps the gate.\n- Leads the watch.\n- Owes the Ledger.';
		const quote = '- Keeps the gate. - Leads the watch. - Owes the Ledger.';
		expect(marked(body, [flag('f', side(quote), elsewhere)]).map((mark) => mark.text)).toEqual([
			'Keeps the gate.|Leads the watch.|Owes the Ledger.'
		]);
		const marks = flaggedSentences(body, 'vane', [flag('f', side(quote), elsewhere)]);
		const html = drawMarks(
			renderMarkdown(insertMarks(body, marks).text, 'world', [], 'gm'),
			marks,
			() => '<a></a>'
		);
		expect(html.match(/data-flagged[^>]*>[^<]*<\/span>/g)).toHaveLength(3);
		expect(html.match(/<a><\/a>/g)).toHaveLength(1);
		expect(html).toMatch(/Owes the Ledger\.<\/span><a><\/a><\/li>/);
	});

	it('marks the one occurrence the quote was read from', () => {
		const body = 'He lies. He waits.\n\n:::secret\nHe lies.\n:::';
		const second = body.lastIndexOf('He lies.');
		for (const at of [0, second]) {
			const [mark, ...more] = flaggedSentences(body, 'vane', [
				flag('f', side('He lies.', 'vane', 'Aldric Vane', at), elsewhere)
			]);
			expect([mark!.parts[0]!.start, more]).toEqual([at, []]);
		}
	});
});

describe('the mark in the rendered text', () => {
	it.each([
		['He is **gone.**', '<strong>gone.</strong>'],
		['He *never came back.*', '<em>never came back.</em>'],
		['_Dismissed_ from the watch.', '<em>Dismissed</em>'],
		['He left in the _thaw_', '<em>thaw</em>'],
		['__Gone.__', '<strong>Gone.</strong>']
	])('keeps the emphasis of %s', (body, emphasis) => {
		const marks = flaggedSentences(body, 'vane', [flag('f', side(body), elsewhere)]);
		const html = drawMarks(
			renderMarkdown(insertMarks(body, marks).text, 'world', [], 'gm'),
			marks,
			() => ''
		);
		expect(marks).toHaveLength(1);
		expect(html).toContain(emphasis);
		expect(html.replace(/<[^>]*>/g, '')).not.toMatch(/[*_\u2e22-\u2e25]/);
	});

	it('underlines the sentence, keeps its mentions linked and puts one link per flag after it', () => {
		const body = '- Aldric was *dismissed* by [[Iselde]]. He waits.';
		const marks = flaggedSentences(body, 'vane', [
			flag('f1', side('Aldric was *dismissed* by Iselde.'), elsewhere),
			flag('f2', side('Aldric was *dismissed* by Iselde.'), elsewhere)
		]);
		const html = drawMarks(
			renderMarkdown(insertMarks(body, marks).text, 'world', [], 'gm'),
			marks,
			(mark, n, total) => `<a data-flag="${mark.id}">${n}/${total}</a>`
		);
		expect(html).toMatch(
			/<li><span [^>]*data-flagged[^>]*>Aldric was <em>dismissed<\/em> by .*Iselde.*\.<\/span><a data-flag="f1">1\/2<\/a><a data-flag="f2">2\/2<\/a> He waits\.<\/li>/
		);
		expect(html).not.toMatch(/[\u2e22-\u2e25]/);
	});

	it('moves an offset of the text along with the marks put before it', () => {
		const body = 'One thing. Two things. Three.';
		const marks = flaggedSentences(body, 'vane', [flag('f1', side('Two things.'), elsewhere)]);
		const { text, shift } = insertMarks(body, marks);
		const at = body.indexOf('Three.');
		expect(text.slice(shift(at), shift(at + 'Three.'.length))).toBe('Three.');
	});
});
