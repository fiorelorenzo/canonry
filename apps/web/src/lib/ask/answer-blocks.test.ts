import { describe, expect, it } from 'vitest';
import { buildNameIndex } from '#lib/components/entry/live-links.ts';
import { answerAsText, answerBlocks } from './answer-blocks.ts';

const index = buildNameIndex([]);
const said = (answer: string) =>
	answerBlocks(answer, index, 'it').map((block) =>
		block.lines.map((line) => line.map((part) => part.text).join(''))
	);

describe('an answer as blocks', () => {
	it('fuses prepositions in what it says and leaves a quoted sentence as it is stored', () => {
		expect(said('La luce di Il Faro: “La porta di Il Faro è chiusa.”')).toEqual([
			['La luce del Faro: “La porta di Il Faro è chiusa.”']
		]);
	});

	it('reads paragraphs, lists and bold, and copies the words alone', () => {
		const answer = '**Due voci**\n\n- una\n- [Rivedi](/w/x/proposals)';
		expect(answerBlocks(answer, index, 'it').map((block) => block.kind)).toEqual(['p', 'ul']);
		expect(answerAsText(answer)).toBe('Due voci\n\n- una\n- Rivedi');
	});
});
