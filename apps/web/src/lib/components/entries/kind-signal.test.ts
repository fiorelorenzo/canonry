import { describe, expect, it } from 'vitest';
import { KindCatalogue, shippedKindViews } from '#lib/kinds.ts';
import { kindFromWriting } from './kind-signal';

const kinds = new KindCatalogue(
	[
		...shippedKindViews(),
		{
			key: 'tavern',
			label: 'Tavern',
			labels: { it: 'Taverna' },
			parentKey: 'place',
			rootKey: 'place',
			shipped: false
		}
	],
	'en'
);

describe('kindFromWriting', () => {
	it('reads a kind written in a sentence, in either language, and quotes it', () => {
		expect(kindFromWriting('Tide Market', 'Un luogo sul molo di [[Valdoria]].', kinds)).toEqual({
			kind: 'place',
			quote: 'Un luogo sul molo di Valdoria.',
			from: 'text'
		});
		expect(kindFromWriting('Corvin', 'A character of the lower pier.', kinds)?.kind).toBe(
			'character'
		);
	});

	it('takes the name before the text, and a kind of the world’s own before a shipped one', () => {
		expect(kindFromWriting('The Rat Tavern', 'A faction meets here.', kinds)).toEqual({
			kind: 'tavern',
			quote: 'The Rat Tavern',
			from: 'name'
		});
		expect(kindFromWriting('The Rat', 'A place, a taverna by the sea.', kinds)?.kind).toBe(
			'tavern'
		);
	});

	it('ignores a mention, a word inside another and anything past the first sentences', () => {
		expect(kindFromWriting('The Rat', 'It is next to [[The Old Place]].', kinds)).toBeNull();
		expect(kindFromWriting('Placebo', 'The eventual owner is unknown.', kinds)).toBeNull();
		expect(kindFromWriting('The Rat', 'One. Two. Three. It is a faction.', kinds)).toBeNull();
	});

	it('says nothing when nothing names a kind', () => {
		expect(kindFromWriting('', '', kinds)).toBeNull();
		expect(kindFromWriting('Aldric Vane', 'He drinks on credit.', kinds)).toBeNull();
	});
});
