import { describe, expect, it } from 'vitest';
import { locateVisibleSentence, redactWithdrawn, spanWithdrawn } from './withdrawal.js';

const revealed = 'Aldric was dismissed from the watch. He drinks at the Gilded Rat.';

describe('what the GM takes back from a revealed text (LOR-1583)', () => {
	it.each([
		[
			'moved into a secret block',
			'He drinks at the Gilded Rat.\n\n:::secret\nAldric was dismissed from the watch.\n:::'
		],
		[
			'moved into a GM note',
			'He drinks at the Gilded Rat.\n:::gmnote\nAldric was dismissed from the watch.\n:::'
		],
		[
			'moved and reworded',
			'He drinks at the Gilded Rat.\n\n:::secret\nThe watch dismissed Aldric for theft.\n:::'
		],
		[
			'fenced where it stood',
			':::secret\nAldric was dismissed from the watch.\n:::\nHe drinks at the Gilded Rat.'
		]
	])('drops a sentence %s', (_, live) => {
		expect(redactWithdrawn(revealed, live)).toBe('He drinks at the Gilded Rat.');
	});

	it.each([
		['reworded', 'Aldric left the watch. He drinks at the Gilded Rat.'],
		['deleted', 'He drinks at the Gilded Rat.'],
		[
			'deleted beside an unrelated secret',
			'He drinks at the Gilded Rat.\n:::secret\nSennah poisons the ale.\n:::'
		],
		[
			'kept and also said in a secret',
			`${revealed}\n:::secret\nAldric was dismissed from the watch.\n:::`
		]
	])('keeps a sentence the GM only %s', (_, live) => {
		expect(redactWithdrawn(revealed, live)).toBe(revealed);
	});

	it('reads a link as the name it writes, and in Italian', () => {
		const said = '[[Aldric]] ha tradito la guardia.';
		expect(
			spanWithdrawn(said, 0, said.length, ':::secret\nAldric ha tradito la guardia cittadina.\n:::')
		).toBe(true);
	});

	it.each([
		['He is the heir.', 'She thinks he is the heir.'],
		['The captain took the bribe.', 'Nobody can prove the captain took the bribe.']
	])('drops "%s" although a sentence left visible holds its words', (hidden, visible) => {
		const live = `:::secret\n${hidden}\n:::\n\n${visible}`;
		expect(redactWithdrawn(`${hidden} ${visible}`, live)).toBe(visible);
		expect(locateVisibleSentence(`${hidden} ${visible}`, 0, hidden.length, live)).toBeNull();
	});

	it.each([
		['È l’erede.', 'Il porto è chiuso.'],
		['Ésopo lo sa.', 'The gate is shut.'],
		['Он предатель.', 'The gate is shut.']
	])('takes only the fenced sentence when the next opens with "%s"', (hidden, visible) => {
		expect(redactWithdrawn(`${visible} ${hidden}`, `${visible}\n\n:::secret\n${hidden}\n:::`)).toBe(
			visible
		);
	});

	it('leaves no empty list item behind', () => {
		expect(
			redactWithdrawn(
				'- Aldric was dismissed.\n- He drinks.',
				':::secret\nAldric was dismissed.\n:::\n- He drinks.'
			)
		).toBe('- He drinks.');
	});
});

describe('a table row taken back from a revealed text', () => {
	const rows = [
		'| Item | Count |',
		'| --- | --- |',
		'| Rigged lanterns | 7 |',
		'| Salt barrels | 12 |',
		'| Old maps | 3 |'
	];
	const text = (lines: string[]) => `The stores.\n\n${lines.join('\n')}\n\nHe counts them.`;
	const fencing = (line: string) =>
		`${text(rows.filter((row) => row !== line))}\n\n:::secret\n${line}\n:::`;

	it.each([
		['first', rows[2]!],
		['middle', rows[3]!],
		['last', rows[4]!]
	])('takes the whole line of the %s row, and the table stands', (_, line) => {
		expect(redactWithdrawn(text(rows), fencing(line))).toBe(
			text(rows.filter((row) => row !== line))
		);
	});

	it('empties the header and keeps the rows under it', () => {
		expect(redactWithdrawn(text(rows), fencing(rows[0]!))).toBe(
			text(['|  |  |', ...rows.slice(1)])
		);
	});
});
