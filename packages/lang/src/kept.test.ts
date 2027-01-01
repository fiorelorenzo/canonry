import { describe, expect, it } from 'vitest';
import {
	hiddenSentences,
	keepHidden,
	pointsAt,
	stillOpen,
	keepPlot,
	plotUnits,
	secretLines,
	keepsAll,
	namedOnlyInSecret,
	openKept,
	openSentences,
	type KeepInput
} from './kept.js';
import { maskSecretBlocks } from './secret-blocks.js';

const bank =
	'A merchant bank that lends at knife point.\n\n:::secret\nThe Ledger secretly pays Aldric Vane to look the other way.\n:::';
const aldric = 'Aldric Vane was dismissed from the watch.';

const world = (
	after: string,
	strictness: KeepInput['strictness'],
	over: Partial<KeepInput> = {}
): KeepInput => ({
	before: aldric,
	after,
	entryId: 'aldric',
	hidden: hiddenSentences(bank).map((sentence) => ({ entryId: 'ledger', sentence })),
	open: () => [...openSentences(bank), aldric],
	entries: [
		{ id: 'aldric', names: ['Aldric Vane', 'Aldric'] },
		{ id: 'ledger', names: ['The Ashen Ledger', 'Ledger'] }
	],
	strictness,
	...over
});

describe('keepHidden', () => {
	it('keeps an addition that says a secret again, with the text before it unchanged', () => {
		const kept = keepHidden(
			world(`${aldric} The Ledger pays Aldric Vane secretly to look the other way.`, 'stated')
		);
		expect(openSentences(kept.after)).toEqual([aldric]);
		expect(hiddenSentences(kept.after)).toEqual([
			'The Ledger pays Aldric Vane secretly to look the other way.'
		]);
	});

	it('keeps the whole addition when one sentence of it says the secret', () => {
		const kept = keepHidden(
			world(
				`${aldric} He drinks alone. The Ledger secretly pays Aldric Vane to look the other way.`,
				'stated'
			)
		);
		expect(openSentences(kept.after)).toEqual([aldric]);
		expect(hiddenSentences(kept.after)).toContain('He drinks alone.');
	});

	it('keeps an addition whose heading says the secret', () => {
		const kept = keepHidden(
			world(
				`${aldric}\n\n## The Ledger secretly pays Aldric Vane to look away\n\nHe drinks.`,
				'stated'
			)
		);
		expect(openSentences(kept.after)).toEqual([aldric]);
	});

	it('leaves an addition about something else as it was written', () => {
		const after = `${aldric} He now walks with a limp.`;
		expect(keepHidden(world(after, 'stated')).after).toBe(after);
	});

	it('leaves a secret the world also says openly', () => {
		const after = `${aldric} The Ledger secretly pays Aldric Vane to look the other way.`;
		const input = world(after, 'stated', {
			open: () => ['The Ledger secretly pays Aldric Vane to look the other way.']
		});
		expect(keepHidden(input).after).toBe(after);
	});

	// A writer that read the secret may say it in other words, or in another language.
	it('keeps what a writer of secrets adds about one when nothing open accounts for it', () => {
		const kept = keepHidden(world(`${aldric} La banca Ledger gli paga il silenzio.`, 'touched'));
		expect(openSentences(kept.after)).toEqual([aldric]);
	});

	it('leaves what the GM asked for in their own words', () => {
		const after = `${aldric} He now walks with a limp.`;
		const input = world(after, 'touched', {
			asked: ['Add to Aldric Vane that he now walks with a limp.']
		});
		expect(keepHidden(input).after).toBe(after);
	});

	it('leaves a draft that names nobody a secret is about', () => {
		const after = 'The smithy rings all day.';
		const input = world(after, 'touched', {
			before: '',
			entryId: null,
			// Nothing comes near a secret, so the world's open text is never read for it.
			open: () => {
				throw new Error('not needed');
			}
		});
		expect(keepHidden(input).after).toBe(after);
	});
});

describe('keepHidden on what a draft already had', () => {
	const secret = 'The Ledger secretly pays Aldric Vane to look the other way.';
	const before = `A bank.\n\n:::secret\n${secret}\n:::`;
	const own = (after: string) =>
		keepHidden(
			world(after, 'stated', {
				before,
				entryId: 'ledger',
				hidden: [{ entryId: 'ledger', sentence: secret }],
				open: () => ['A bank.']
			})
		);

	it("keeps an open copy of the entry's own secret", () => {
		expect(openSentences(own(`${before}\n\n${secret}`).after)).toEqual(['A bank.']);
		expect(openSentences(own(`A bank.\n\n${secret}`).after)).toEqual(['A bank.']);
		expect(hiddenSentences(own(`A bank.\n\n${secret}`).after)).toEqual([secret]);
	});

	it('only keeps what a writer was given to read about the subject', () => {
		const after = `${aldric} La banca gli paga il silenzio.`;
		expect(keepHidden(world(after, 'touched', { given: ['A bank.'] })).after).toBe(after);
		expect(keepHidden(world(after, 'touched', { given: [bank] })).kept).toHaveLength(1);
	});
});

describe('openKept', () => {
	it('opens what was added and leaves the secret that was there', () => {
		const after = 'A bank.\n\n:::secret\nIt pays the watch. It pays Aldric.\n:::';
		expect(openKept(after, [{ text: 'It pays Aldric.', replaces: null }])).toBe(
			'A bank.\n\nIt pays Aldric.\n\n:::secret\nIt pays the watch.\n:::'
		);
	});

	it('puts an opened rewrite in the place of the sentence it rewrote', () => {
		const before = 'Aldric Vane drinks alone. He sleeps late.';
		const kept = keepHidden(
			world('Aldric Vane drinks alone for the Ledger, which pays him. He sleeps late.', 'touched', {
				before
			})
		);
		expect(openSentences(kept.after)).toEqual(['Aldric Vane drinks alone.', 'He sleeps late.']);
		expect(openKept(kept.after, kept.kept)).toBe(
			'Aldric Vane drinks alone for the Ledger, which pays him. He sleeps late.'
		);
	});
});

describe('maskSecretBlocks', () => {
	const body = 'One.\n\n:::secret\nTwo.\n:::\n\nThree.';

	it('gives a writer none of the fenced text and puts it back where it was', () => {
		const { masked, restore } = maskSecretBlocks(body);
		expect(masked).not.toContain('Two.');
		expect(restore(masked.replace('Three.', 'Three, again.'))).toBe(
			'One.\n\n:::secret\nTwo.\n:::\n\nThree, again.'
		);
	});

	it('puts a block whose mark was dropped after the text', () => {
		expect(maskSecretBlocks(body).restore('One. Three.')).toBe(
			'One. Three.\n\n:::secret\nTwo.\n:::'
		);
	});

	it('closes a block left open, so what is written after it stays in the open', () => {
		const { masked, restore } = maskSecretBlocks('One.\n:::secret\nTwo.');
		expect(openSentences(restore(`${masked}\n\nThree.`))).toEqual(['One.', 'Three.']);
	});
});

describe('namedOnlyInSecret', () => {
	it('is a name a secret has and nothing open does', () => {
		const hidden = [{ entryId: 'a', sentence: 'Aldric is the Grey Fox.' }];
		expect(namedOnlyInSecret('the Grey Fox', hidden, ['Aldric drinks.'])).toBe(true);
		expect(namedOnlyInSecret('Aldric', hidden, ['Aldric drinks.'])).toBe(false);
	});
});

describe('keepsAll', () => {
	const before = 'Vane is loyal to Ida. He owes 50 crowns.\n\n:::secret\nHe sells tips.\n:::';

	it('takes new sentences and a linked name', () => {
		expect(keepsAll(before, `${before.replace('Ida', '[[Ida]]')}\n\nHe keeps a dog.`)).toBe(true);
	});

	it.each([
		['a negation', before.replace('is loyal', 'is not loyal')],
		['a number', before.replace('50', '90')],
		['a name swapped', before.replace('Vane is loyal to Ida', 'Ida is loyal to Vane')],
		['a sentence carried on', before.replace('to Ida.', 'to Ida and to nobody else.')],
		[
			'a secret told in the open',
			before.replace(':::secret\nHe sells tips.\n:::', 'He sells tips.')
		]
	])('refuses %s', (_label, after) => {
		expect(keepsAll(before, after)).toBe(false);
	});
});

describe('keepsAll on a list', () => {
	const list = 'Stores:\n\n- rope\n- salt';

	it('takes a new item and refuses a changed one', () => {
		expect(keepsAll(list, `${list}\n- tar`)).toBe(true);
		expect(keepsAll(list, list.replace('- salt', '- salt and tar'))).toBe(false);
	});
});

describe('keepPlot', () => {
	it('moves only the open sentences named, and leaves a heading and a secret where they are', () => {
		const body =
			'# The Toll House\n\nA ferry on the river. The wardens are its owners.\n\n:::secret\nIt is bankrupt.\n:::';
		const after = keepPlot(body, [
			'The wardens are its owners.',
			'# The Toll House',
			'It is bankrupt.'
		]);

		expect(openSentences(after)).toEqual(['# The Toll House', 'A ferry on the river.']);
		expect(hiddenSentences(after)).toEqual(['The wardens are its owners.', 'It is bankrupt.']);
	});

	it('keeps a sentence where it stood, between the ones around it', () => {
		const after = keepPlot('The mill is old. The miller drowned his brother. Flour is cheap.', [
			'The miller drowned his brother.'
		]);

		expect(after).toBe(
			'The mill is old.\n\n:::secret\nThe miller drowned his brother.\n:::\n\nFlour is cheap.'
		);
	});

	it('puts neighbours under one block', () => {
		const after = keepPlot('Nothing moves. The duke is dead. His son knows.', [
			'The duke is dead.',
			'His son knows.'
		]);

		expect(after).toBe('Nothing moves.\n\n:::secret\nThe duke is dead. His son knows.\n:::');
	});
});

describe('plotUnits', () => {
	it('tells apart the items of a list and a bracketed aside, and keeps an abbreviation whole', () => {
		expect(
			plotUnits(
				'- a pole\n- a rope\n\nThe inn is small. (Its keeper is a spy.) Fr. Aldo blesses it.\n\n:::secret\nIt burns.\n:::'
			)
		).toEqual([
			'- a pole',
			'- a rope',
			'The inn is small.',
			'(Its keeper is a spy.)',
			'Fr. Aldo blesses it.'
		]);
	});

	it('moves one item of a list and leaves the others', () => {
		const body = keepPlot('- a pole\n- a key to the toll box\n- a rope', [
			'- a key to the toll box'
		]);

		expect(openSentences(body).join(' ')).not.toContain('key');
		expect(body).toContain('- a pole');
		expect(body).toContain('- a rope');
	});

	it('brings the sub-items after a kept one back to the margin, so none reads as code', () => {
		const after = keepPlot(
			'- Parent\n    - The child is a spy.\n    - Other child\n        - Grandchild\n- Next',
			['- The child is a spy.']
		);

		expect(after).toBe(
			'- Parent\n\n:::secret\n- The child is a spy.\n:::\n\n- Other child\n    - Grandchild\n- Next'
		);
	});
});

describe('a numbered item', () => {
	const list = '1. The door is a trap.\n2. A rope hangs there.';

	it('is one unit, and keeping it back leaves no bare number', () => {
		expect(plotUnits(list)).toEqual(['1. The door is a trap.', '2. A rope hangs there.']);
		expect(openSentences(keepPlot(list, ['1. The door is a trap.']))).toEqual([
			'2.',
			'A rope hangs there.'
		]);
		expect(pointsAt('1.', ['1. The door is a trap.'])).toBe(false);
		expect(pointsAt('The door is a trap.', ['1. The door is a trap.'])).toBe(true);
	});

	it('is not hidden twice', () => {
		const once = keepPlot('It burns.', ['It burns.']);

		expect(keepPlot(`It burns.\n\n${once}`, ['It burns.'])).toBe(once);
	});
});

describe('stillOpen', () => {
	it('is what the text still says in the open, word for word', () => {
		const sentences = ['It burns.', 'It was never here.'];

		expect(stillOpen('It burns. It was not here.', sentences)).toEqual(['It burns.']);
		expect(stillOpen('It is small.\n\n:::secret\nIt burns.\n:::', sentences)).toEqual([]);
	});
});

describe('pointsAt', () => {
	it('finds a pointed sentence in a line that holds it, and in no other', () => {
		const sentences = ['She secretly pays the wardens.'];

		expect(pointsAt('At dusk. She secretly pays the wardens.', sentences)).toBe(true);
		expect(pointsAt('She pays the wardens.', sentences)).toBe(false);
		expect(pointsAt('', sentences)).toBe(false);
	});
});

describe('secretLines', () => {
	it('marks every sentence of a line that calls itself a secret, and no other', () => {
		const body = [
			'## Segreti della casa',
			'',
			'SEGRETO, solo per il GM: fu lui. Nessuno lo sa.',
			'- Solo GM: the key is under the sill.',
			'**Secret:** she is his sister.',
			'GM only: the well is dry.',
			'GM only. The duke is dead.',
			'Segreto. La chiave è sua.',
			'',
			'Segretamente la ama. A secretary keeps the log.',
			'Segreto di Pulcinella, the old tale.',
			'Secret passages connect the towers.',
			'Secret-keeper of the order. Solo GM e giocatori esperti.',
			'',
			':::secret',
			'Segreto: già nascosto.',
			':::'
		].join('\n');
		expect(secretLines(body)).toEqual([
			'SEGRETO, solo per il GM: fu lui.',
			'Nessuno lo sa.',
			'- Solo GM: the key is under the sill.',
			'**Secret:** she is his sister.',
			'GM only: the well is dry.',
			'GM only.',
			'The duke is dead.',
			'Segreto.',
			'La chiave è sua.'
		]);
	});
});
