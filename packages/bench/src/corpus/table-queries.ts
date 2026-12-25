/**
 * What a GM types into the table's search: descriptions and misspelt names with the entries
 * that answer them, things no canon holds, and queries written after the floor was chosen.
 * Read by `table-search-sweep.ts`, which derives the floor, and by the `search` suite.
 */

/** "Who is this", typed while a player waits: a description or a misspelt name. */
export const DESCRIPTIONS: Record<'en' | 'it', [query: string, ...entries: string[]][]> = {
	en: [
		['the dismissed captain', 'aldric-vane'],
		['innkeeper', 'mother-sennah', 'the-gilded-rat'],
		['the harbour magistrate', 'iselde-wrenn'],
		['the debt collector', 'dagny-holt'],
		['the accountant', 'ezio-conti'],
		['merchant bank', 'the-ashen-ledger'],
		['smugglers at the old wharf', 'la-cricca-del-molo'],
		['the new recruit', 'pell-ashcombe'],
		['sergeant of the watch', 'sera-voss'],
		['the ship with two masts', 'the-brackish-hand'],
		['the poorest quarter', 'the-lantern-quarter'],
		['the winter the strait froze', 'the-sable-winter'],
		['the drowned man', 'the-drowning-at-the-old-wharf'],
		['Aldrik Vain', 'aldric-vane'],
		['Isolde Wren', 'iselde-wrenn'],
		['Dagni Holt', 'dagny-holt'],
		['Sennah the surgeon', 'mother-sennah']
	],
	it: [
		['il capitano congedato', 'aldric-vane'],
		['la locandiera', 'mother-sennah', 'the-gilded-rat'],
		['il magistrato del porto', 'iselde-wrenn'],
		['chi riscuote i debiti', 'dagny-holt'],
		['il ragioniere', 'ezio-conti'],
		['la banca che presta col coltello', 'the-ashen-ledger'],
		['i contrabbandieri del porto vecchio', 'la-cricca-del-molo'],
		['la nuova recluta', 'pell-ashcombe'],
		['la sergente della guardia', 'sera-voss'],
		['la nave a due alberi', 'the-brackish-hand'],
		['il quartiere più povero', 'the-lantern-quarter'],
		["l'inverno in cui si ghiacciò lo stretto", 'the-sable-winter'],
		["l'uomo annegato", 'the-drowning-at-the-old-wharf'],
		['Aldrich Vain', 'aldric-vane'],
		['Iselda Wren', 'iselde-wrenn'],
		['la locanda del topo dorato', 'the-gilded-rat']
	]
};

/** Things no canon here holds, the community world included: the right answer is no row. */
export const ABSENT = [
	'Lord Harrowgate of the Iron Spire',
	'the clockwork owl of Vessimer',
	'Brother Anselm the beekeeper',
	'the railway station',
	'the Crimson Orchard',
	'Captain Yusra Haldane',
	'the glass cathedral of Ombrevale',
	'the salt tax riots of Quell',
	"the oracle's parrot",
	'the printing press',
	'il vescovo di Montegrigio',
	"la torre dell'orologio di Vessimer",
	"fratello Anselmo l'apicoltore",
	'la stazione dei treni',
	'il frutteto cremisi',
	'la capitana Yusra Haldane',
	'la cattedrale di vetro di Ombrevale',
	'la rivolta del sale a Quell',
	"il pappagallo dell'oracolo",
	'la tipografia'
];

/** Half Italian, a third about nothing in the canon. */
export const HELD_OUT: [query: string, ...entries: string[]][] = [
	['who gave the new captain his job?', 'iselde-wrenn', 'bryn-oswald'],
	['a body pulled out of the water and called an accident', 'the-drowning-at-the-old-wharf'],
	['a lender that keeps better books than the court', 'the-ashen-ledger'],
	['where the old soldier always sits to drink', 'aldric-vane', 'the-gilded-rat'],
	['the woman who stitched up soldiers in the cold year', 'mother-sennah'],
	['dove la campana del porto si sente per prima', 'the-bell-quarter'],
	['quante chiavi servono per aprire la cassa dei mercanti', 'cassaforte-della-casa'],
	['dove tiene il sigillo il magistrato', 'harbour-seal'],
	['la barca che cambia bandiera secondo il carico', 'the-brackish-hand'],
	['il ghiaccio che si è rotto tutto in una volta', 'the-thaw'],
	['the blacksmith who forges silver arrows'],
	['a zoo of exotic animals'],
	['la biblioteca dei maghi del fuoco'],
	['il treno per la capitale'],
	['la regina delle fate del deserto']
];
