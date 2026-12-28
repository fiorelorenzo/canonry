/**
 * Invented dense notebook pages for the tests of LOR-2093: an Italian one as OneNote exports it,
 * with lists, a table, headings and running prose, and an English one in Markdown. Every name is
 * made up.
 */

export interface Named {
	name: string;
	/** What the page says of it, which a card about it would say again. */
	said: string;
}

export const ITALIAN_PEOPLE: Named[] = [
	['Brunilde', 'forgia le spade della guardia cittadina'],
	['Ottavio', 'comanda le sentinelle del ponte vecchio'],
	['Serafina', 'vende erbe amare al mercato del sale'],
	['Ludovico', 'custodisce le chiavi della torre dei registri'],
	['Ginevra', 'guida le carovane attraverso la palude grigia'],
	['Teobaldo', 'presta denaro ai mercanti a tassi feroci'],
	['Isotta', 'ricama gli stendardi per le feste del raccolto'],
	['Ruggero', 'addestra i falchi nella voliera del conte'],
	['Melisenda', 'canta nelle taverne e raccoglie segreti'],
	['Corrado', 'scava le fosse dietro la cappella sconsacrata'],
	['Fiammetta', 'distilla veleni per chi paga in argento'],
	['Gualtiero', 'tiene il faro spento sulla scogliera nera']
].map(([name, said]) => ({ name: name!, said: said! }));

export const ITALIAN_PLACES: Named[] = [
	['Vallombra', 'borgo di taglialegna ai piedi del monte'],
	['Pietrafosca', 'cava abbandonata piena di pipistrelli'],
	['Lungacqua', 'porto fluviale dove attraccano le chiatte'],
	['Montecorvo', 'fortezza diroccata che domina la strada'],
	['Selvaspina', 'bosco fitto che nessun cacciatore attraversa'],
	['Acquamorta', 'stagno fermo dove affiorano vecchie monete'],
	['Rocca Vermiglia', 'castello di mattoni rossi del margravio'],
	['Borgo Cenere', 'quartiere bruciato due inverni fa'],
	['Fontechiara', 'sorgente sacra dove si lavano i neonati'],
	['Cimaventosa', 'passo di montagna battuto dalle tempeste']
].map(([name, said]) => ({ name: name!, said: said! }));

export const ITALIAN_FACTIONS: Named[] = [
	['Lanterne Mute', 'contrabbandano sale di notte'],
	['Corvi di Ferro', 'riscuotono pedaggi che nessuno ha autorizzato'],
	['Sorelle del Guado', 'curano i feriti senza chiedere nomi'],
	['Banda del Tasso', 'svuota le cantine dei ricchi']
].map(([name, said]) => ({ name: name!, said: said! }));

export const ITALIAN_ITEMS: Named[] = [
	['Campana di Ossidiana', 'suona da sola quando muore un nobile'],
	['Mappa di Orsola', 'segna un tunnel sotto le mura'],
	['Anello Spezzato', 'apre lo scrigno del vescovo'],
	['Stocco di Alderico', 'non arrugginisce mai']
].map(([name, said]) => ({ name: name!, said: said! }));

/** In the order the page names them. */
export const ITALIAN_NAMED = [
	...ITALIAN_PEOPLE,
	...ITALIAN_PLACES,
	...ITALIAN_FACTIONS,
	...ITALIAN_ITEMS
];

/** A OneNote page holding thirty things: a heading and a date, two lists, a table and prose. */
export const ITALIAN_PAGE = [
	'<html>',
	'<head><title>Taccuino di Vallombra</title></head>',
	'<body>',
	'<h1>Taccuino di Vallombra</h1>',
	'<p>lunedì 4 marzo 2024</p>',
	'<p>10:32</p>',
	'<h2>Persone</h2>',
	'<ul>',
	...ITALIAN_PEOPLE.map(({ name, said }) => `<li>${name}, ${said}.</li>`),
	'</ul>',
	'<h2>Luoghi</h2>',
	'<table>',
	'<tr><th>Luogo</th><th>Descrizione</th></tr>',
	...ITALIAN_PLACES.map(({ name, said }) => `<tr><td>${name}</td><td>${said}</td></tr>`),
	'</table>',
	'<h2>Fazioni</h2>',
	...ITALIAN_FACTIONS.map(({ name, said }) => `<p>Si parla di ${name}, che ${said}.</p>`),
	'<h2>Oggetti</h2>',
	'<ul>',
	...ITALIAN_ITEMS.map(({ name, said }) => `<li>${name}: la leggenda dice che ${said}.</li>`),
	'</ul>',
	'<nav><a href="indice.htm">Torna all’indice</a></nav>',
	'</body>',
	'</html>'
].join('\n');

export const ENGLISH_PEOPLE: Named[] = [
	['Aldric', 'commands the harbour watch at night'],
	['Mira', 'keeps the ledgers of the salt guild'],
	['Corvin', 'smuggles lamp oil past the customs house'],
	['Isolde', 'trains war hounds for the margrave'],
	['Tobin', 'digs graves behind the drowned chapel'],
	['Ysolde', 'brews bitter tonics for sailors'],
	['Garrick', 'guards the only bridge over the gorge'],
	['Elspeth', 'collects debts with a quiet smile'],
	['Fenwick', 'paints portraits that age overnight'],
	['Rowena', 'leads pilgrims across the salt flats']
].map(([name, said]) => ({ name: name!, said: said! }));

export const ENGLISH_PLACES: Named[] = [
	['Greyhollow', 'a village of charcoal burners'],
	['Saltmarch', 'a causeway flooded at every tide'],
	['Kestrel Tor', 'a ruined watchtower full of crows'],
	['Mournwell', 'a shaft where nobody drops a bucket'],
	['Ashford Cross', 'a market where stolen goods change hands']
].map(([name, said]) => ({ name: name!, said: said! }));

export const ENGLISH_NAMED = [...ENGLISH_PEOPLE, ...ENGLISH_PLACES];

export const ENGLISH_PAGE = [
	'---',
	'tags: [session, prep]',
	'---',
	'# Saltmarch notes',
	'',
	'## People',
	'',
	...ENGLISH_PEOPLE.map(({ name, said }) => `- **${name}**, who ${said}.`),
	'',
	'## Places',
	'',
	'| Place | What it is |',
	'| ----- | ---------- |',
	...ENGLISH_PLACES.map(({ name, said }) => `| ${name} | ${said} |`),
	'',
	'[[Index]]'
].join('\n');
