// LOR-1597, LOR-2288: the words that say what kind a thing is, in English and Italian. The app
// reads a kind from a GM's own writing with them, and the reading pass from a name before it asks
// a model.
import { withoutArticle } from './aliases.js';

/** The shipped kinds' own names. */
export const SHIPPED_KIND_WORDS = {
	character: ['Character', 'Personaggio'],
	place: ['Place', 'Luogo'],
	faction: ['Faction', 'Fazione'],
	event: ['Event', 'Evento'],
	item: ['Item', 'Oggetto'],
	session: ['Session', 'Sessione']
} as const;

type NamedKind = 'place' | 'faction' | 'item' | 'event';

/** The words a name of such a thing opens with. Read only there: "she lives in a town" says
 * nothing about her. No word that is also a common first name or title of a person. */
const NAME_OPENINGS: Record<NamedKind, string> = {
	place:
		'taverna locanda osteria tavern inn castello castle rocca fortezza fortress torre tower ' +
		'città city town villaggio village borgo porto port harbour harbor mercato market tempio ' +
		'temple chiesa church abbazia abbey monastero monastery santuario shrine foresta bosco ' +
		'forest palude swamp marsh montagna monte mount mountain valle valley isola isle island ' +
		'lago lake fiume ponte bridge strada road piazza square palazzo palace bottega shop cripta ' +
		'crypt miniera mine caverna grotta cave rovine ruins regno kingdom biblioteca library ' +
		'prigione prison cimitero graveyard cemetery quartiere district',
	faction:
		'gilda guild ordine order culto cult confraternita brotherhood fratellanza compagnia ' +
		'company clan lega league esercito army consiglio council setta sect',
	item:
		'spada sword anello ring amuleto amulet pugnale dagger corona crown libro book mappa map ' +
		'chiave key bastone staff scettro sceptre scudo shield pozione potion calice chalice ' +
		'reliquia relic grimorio grimoire lanterna lantern',
	event: 'battaglia battle assedio siege guerra war festa festival rivolta revolt torneo tournament'
};

const OPENINGS = new Map<string, NamedKind>(
	(Object.keys(NAME_OPENINGS) as NamedKind[]).flatMap((kind) => [
		...NAME_OPENINGS[kind].split(' ').map((word) => [word, kind] as const),
		...SHIPPED_KIND_WORDS[kind].map((word) => [word.toLowerCase(), kind] as const)
	])
);

/** Those that are surnames too: a name opens a thing's with one only where a preposition
 * follows, as in "Chiesa di San Rocco". */
const SURNAMES = new Set(
	(
		'monte chiesa guerra valle ponte porto bosco fiume piazza palazzo rocca torre castello isola ' +
		'lago strada grotta montagna foresta mercato church castle bridge temple forest lake tower ' +
		'market port'
	).split(' ')
);
const PREPOSITION =
	/^\s+(?:di|del|dello|della|dei|degli|delle|da|dal|dalla|de|in|nel|nella|sul|sulla|al|alla|ai|of|on|in|at|under|by)(?![\p{L}])|^\s+(?:dell|d|sull|nell|all)['\u2019]/iu;

const FIRST_WORD = /^\p{L}+(?=\s|$)/u;

/** The kind a name says by its first word, as "La taverna della Foca Zoppa" is a place, and the
 * name as an entry takes it: without the article that stood before that word, capitalised. Null
 * when it opens with no such word. */
export function kindLedName(name: string): { kind: NamedKind; name: string } | null {
	const bare = withoutArticle(name.trim());
	const first = FIRST_WORD.exec(bare)?.[0];
	const kind = first === undefined ? undefined : OPENINGS.get(first.toLowerCase());
	if (kind === undefined) return null;
	if (SURNAMES.has(first!.toLowerCase()) && !PREPOSITION.test(bare.slice(first!.length))) {
		return null;
	}
	return { kind, name: bare[0]!.toUpperCase() + bare.slice(1) };
}
