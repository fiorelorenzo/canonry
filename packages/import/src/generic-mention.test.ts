/** A generic mention is the thing of that name there is; a proper name beside it is not. */
import { describe, expect, it } from 'vitest';
import { genericTarget, saidAsCommonNoun, type KnownThing } from './generic-mention.js';

const thing = (name: string, type = 'place'): KnownThing => ({ id: name, name, type });

/** The decision, as the import takes it: the shape of the names, then how the source writes it. */
function decide(name: string, source: string, known: KnownThing[], type = 'place') {
	const language =
		/^(the|a) |^wreck|^harbour/i.test(`${name} `) || /\b(the|he)\b/i.test(source) ? 'en' : 'it';
	const found = genericTarget({ name, type, language }, known);
	return found && saidAsCommonNoun(found.phrase, source, found.name) ? found.id : null;
}

describe('a generic mention', () => {
	it.each([
		['Santuario', 'Corvo paga il tetto del santuario.', 'Santuario del Sale', 'place'],
		['Il porto di Brumaferro', 'Il porto è comandato da Teodora Vance.', 'Brumaferro', 'place'],
		['Il naufragio', 'La notte del naufragio fu lui.', 'Naufragio della Santa Lia', 'event'],
		['Il faro', 'Nessuno sale più al faro.', 'Faro Spento', 'place'],
		['La gilda', 'Ha paura della gilda.', 'Gilda dei Fanalai', 'faction'],
		['The sanctuary', 'He pays for the roof of the sanctuary.', 'Salt Sanctuary', 'place'],
		['The wreck', 'The night of the wreck, nobody came.', 'Wreck of the Santa Lia', 'event'],
		['The harbour of Ashford', 'The harbour is closed at night.', 'Ashford', 'place']
	])('is the thing it speaks of: %s', (name, source, target, type) => {
		expect(decide(name, source, [thing(target, type)], type)).toBe(target);
	});

	it('is not taken for the thing when the source writes it as a name', () => {
		expect(
			decide('Santuario', 'Alla sera vanno tutti al Santuario, in alto.', [
				thing('Santuario del Sale')
			])
		).toBeNull();
		expect(
			decide('Porto di Brumaferro', 'Salpano dal Porto di Brumaferro.', [thing('Brumaferro')])
		).toBeNull();
	});

	it('is left to ask when two things carry the word', () => {
		expect(
			decide('Santuario', 'Il santuario è chiuso.', [
				thing('Santuario del Sale'),
				thing('Santuario della Nebbia')
			])
		).toBeNull();
	});

	it.each([
		['Santuario della Nebbia', 'Il santuario della Nebbia.', 'Santuario del Sale', 'place'],
		['Porto Nero', 'Il Porto Nero.', 'Porto Bianco', 'place'],
		['Sale', 'Il sale è caro.', 'Santuario del Sale', 'place'],
		['Il porto', 'Il porto è chiuso.', 'Brumaferro', 'place'],
		['The Marsh', 'The Marsh floods.', 'Marsh Road', 'place']
	])('leaves a near name alone: %s', (name, source, other, type) => {
		expect(decide(name, source, [thing(other, type)], type)).toBeNull();
	});

	it('never joins a person, nor two kinds', () => {
		expect(
			decide('Il fabbro', 'Va dal fabbro.', [thing('Fabbro Anselmo', 'character')], 'character')
		).toBeNull();
		expect(
			decide('Il capo di Brumaferro', 'Il capo tace.', [thing('Brumaferro')], 'faction')
		).toBeNull();
	});
});
