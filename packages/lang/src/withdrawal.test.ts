import { describe, expect, it } from 'vitest';
import { redactWithdrawn, withdrawnFrom } from './withdrawal.js';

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
		const withdrawn = withdrawnFrom(
			'[[Aldric]] ha tradito la guardia.',
			':::secret\nAldric ha tradito la guardia cittadina.\n:::'
		);
		expect(withdrawn('[[Aldric]] ha tradito la guardia.')).toBe(true);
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
