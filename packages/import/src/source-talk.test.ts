/** Only a sentence plainly about the note itself is taken off; every true one stays. */
import { describe, expect, it } from 'vitest';
import { withoutSourceTalk } from './source-talk.js';

const COMMENTS = [
	'Il nome proprio non è riportato nella nota.',
	'Non è riportato nella nota.',
	'Il suo nome non è specificato nella nota.',
	'Il ruolo non viene indicato nella nota.',
	'La data non è precisata negli appunti.',
	'Il cognome non è menzionato nel testo.',
	'Luogo menzionato solo nella nota, senza altri dettagli.',
	'Personaggio citato nella nota.',
	'Nominato negli appunti.',
	'La nota non specifica dove si trovi.',
	'La nota non dice altro di lui.',
	'Il testo non indica il suo nome.',
	'Questa nota non fornisce altri dettagli.',
	'Nessun altro dettaglio nella nota.',
	'La sua storia è descritta in un’altra nota.',
	'Its proper name is not given in the note.',
	'The name is not stated in this note.',
	'A place mentioned in the note.',
	'Referenced only in the notes.',
	'The note does not say where it stands.',
	'The text does not say who built it.',
	'This note does not name its owner.',
	'The notes do not mention his age.',
	'Its background is described in a separate note (binder.md).',
	'No further details are given in the note.'
];

const TRUE = [
	'Il suo nome non è ricordato da nessuno.',
	'Il documento descrive il confine tra i due regni.',
	'Il vescovo non è stato nominato.',
	'Il suo nome non è indicato.',
	'Il nome del dio non è mai pronunciato.',
	'Non vengono forniti altri dettagli ai novizi.',
	'Nessuno è stato nominato capitano.',
	'La colpa non è mai stata menzionata a corte.',
	'Sulla nota lasciata alla porta c’è scritto il suo prezzo.',
	'Nella nota che lasciò chiese perdono.',
	'Il debito è citato nella nota del mercante, chiusa in cassaforte.',
	'Il suo nome è scritto nella nota.',
	'La nota dice di fuggire prima dell’alba.',
	'La nota della campana non si dimentica.',
	'Il testo del trattato non specifica i confini.',
	'La fonte non dice mai la verità a chi beve di notte.',
	'La fonte è indicata da una pietra bianca.',
	'Il documento non dice chi erediti il trono.',
	'La pagina strappata parla di un tesoro.',
	'Il file delle guardie è custodito in caserma.',
	'La scheda del prigioniero è stata bruciata.',
	'È descritto nel documento di fondazione.',
	'Il passo non è segnato su nessuna mappa.',
	'Her name is not mentioned in polite company.',
	'The entry only opens at midnight.',
	'The entry is not described in any map.',
	'The bishop was not named.',
	'The note on the door names the price.',
	'Her name is written in the ledger.',
	'The text of the treaty does not say who keeps the ford.',
	'The document does not give him the title.',
	'The source does not freeze in winter.',
	'The page mentions nothing of the fire to his master.',
	'The king is never named in the text of the treaty.',
	'The price is given in the note on the door.',
	'He is described in the notes of the old surgeon.',
	'Her debt is recorded in the note she signed.',
	'The heir was not specified.',
	'No further details were given to the crew.',
	'The singer holds the note longer than anyone.',
	'His crime is mentioned in the song.',
	'The file of the watch is kept in the tower.'
];

describe('what a model says about the note', () => {
	it.each(COMMENTS)('is taken off and handed back: %s', (sentence) => {
		expect(withoutSourceTalk(`Chiesa in una salina. ${sentence}`, '')).toEqual({
			text: 'Chiesa in una salina.',
			removed: [sentence]
		});
	});

	it.each(TRUE)('keeps what is said of the world: %s', (sentence) => {
		expect(withoutSourceTalk(sentence, '')).toEqual({ text: sentence, removed: [] });
	});

	it('leaves no text when that is all there is', () => {
		expect(withoutSourceTalk('Il nome proprio non è riportato nella nota.', '').text).toBe('');
	});

	it('keeps a sentence the source itself holds', () => {
		const own = 'Il suo nome non è riportato nella nota.';
		expect(withoutSourceTalk(own, `# Gilda\n\n${own}\n`).text).toBe(own);
	});

	it('keeps the lines of what it does not touch', () => {
		const body = 'Una salina.\n\n- Vi si conservano i nomi.';
		expect(withoutSourceTalk(body, '').text).toBe(body);
	});
});
