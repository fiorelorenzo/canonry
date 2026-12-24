/**
 * The retrieval gold corpus of `@canonry/eval` with its canon all in one language (LOR-1226).
 *
 * The corpus is mostly English with two entries in Italian or both, so of the four directions
 * a bilingual product has (question and canon in English or Italian) it measures two well and
 * two on a handful of questions. Here every chunk exists in both languages, under the same id
 * and so the same labels: the English canon is the gold chunks with the three Italian or mixed
 * ones translated, the Italian canon the other way round. Names are not translated (SPEC.md §17).
 */
import type { GoldChunk } from '@canonry/eval';

const ENGLISH: Record<string, string> = {
	'la-casa-dei-mercanti#0':
		'La Casa dei Mercanti keeps its records in the Lantern Quarter, not far from the harbour of [[Valdoria]]. Nobody gets in without a debt to settle or a letter of credit to show, and the old Accountant never forgets a name.',
	'la-casa-dei-mercanti#1':
		'Every loan the House grants is written twice: once for the debtor, once for the till. [[The Ashen Ledger]] counts it as a rival, never an ally, and their men never drink at the same table.',
	'smugglers-ledger#0':
		"A ledger nobody at the table has read yet, kept by whoever is running goods through the Lantern Quarter that week. The handwriting changes hands more than the goods do, and nobody has ever admitted to owning it.\n\nThis week's load did not come through the wharf, but through the back door of the inn, where nobody ever looks twice. Whoever writes never signs with their own name, and that is no accident.\n\nHalf the entries are crossed out, and the other half do not match what actually left the harbour that night. Whoever kept it after [[Aldric Vane]] stopped writing has a different hand entirely, but the same habit of saying less than they know."
};

const ITALIAN: Record<string, string> = {
	'aldric-vane#0':
		'Congedato dalla guardia nel disgelo dopo [[The Sable Winter]], ora risponde a [[The Ashen Ledger]]. Beve ancora al [[The Gilded Rat]], nel posto d’angolo che nessuno gli chiede di lasciare.',
	'aldric-vane#1':
		'Trecentoquaranta giurati un tempo pendevano dalle sue labbra. Quaranta lo farebbero ancora, ed è il numero per cui [[Corvin Ashe]] sta pagando.',
	'mother-sennah#0':
		'Gestisce il [[The Gilded Rat]]. È stata chirurga da campo durante [[The Sable Winter]] e non ne parla, il che è a suo modo un modo di parlarne.',
	'corvin-ashe#0':
		'Fattore di [[The Ashen Ledger]]. Detiene la maggior parte dei debiti del Quartiere della Lanterna e nessuna parte del suo affetto.',
	'iselde-wrenn#0':
		'Magistrato del porto. Ha nominato [[Aldric Vane]], e poi lo ha spezzato, e non ha mai spiegato quale delle due cose rimpiange.',
	'valdoria#0':
		'Un porto franco di sei quartieri. Il Quartiere della Lanterna è il più povero e il più chiassoso.',
	'valdoria#1': 'Trecentoquaranta giurati, pagati male, e al momento senza un capitano.',
	'the-gilded-rat#0':
		'Una locanda nel Quartiere della Lanterna. La gestisce [[Mother Sennah]], e il posto d’angolo vicino alla scala si sa che appartiene a qualcuno.',
	'cairnmouth#0':
		'Un paese di pescatori a due giorni di costa. Un terzo è morto di fame in [[The Sable Winter]] quando [[The Sable Reach]] si è ghiacciato, e gli altri ricordano benissimo chi non è venuto. Il capitano Vane ha guidato la guardia durante la seconda gelata, l’inverno dopo il disgelo.',
	'the-ashen-ledger#0':
		'Una banca mercantile che presta con il coltello alla gola e tiene registri migliori di quelli del magistrato.',
	'the-valdoria-watch#0': 'Trecentoquaranta giurati, pagati male e fieri di esserlo lo stesso.',
	'the-sable-winter#0': 'L’anno 1247, quando lo stretto si ghiacciò e [[Cairnmouth]] patì la fame.'
};

/** The gold chunks with every one in `language`; a chunk already in it is kept as written. */
export function canonIn(language: 'en' | 'it', chunks: GoldChunk[]): GoldChunk[] {
	const translated = language === 'en' ? ENGLISH : ITALIAN;
	return chunks.map((chunk) => ({ ...chunk, text: translated[chunk.id] ?? chunk.text }));
}
