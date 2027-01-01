/** LOR-2091: which pages of an upload are taken for rules, and how surely. Invented worlds. */
import { describe, expect, it } from 'vitest';
import { rulesTier } from './rules-detect.js';

const lines = (...all: string[]) => all.join('\n');

const THINGS = ['Cup', 'Bell', 'Comb', 'Lamp', 'Quill', 'Ring', 'Cloak'].flatMap((thing) =>
	['Tide', 'Ember', 'Thorn'].map((of) => `${of} ${thing}`)
);

describe('rulesTier', () => {
	it.each([
		[
			'a price table in English',
			lines(
				'| Ware | Cost |',
				'| --- | --- |',
				'| Rope | 1 gp |',
				'| Torch | 1 cp |',
				'| Lantern | 5 gp |',
				'| Dagger | 2 gp |',
				'| Shield | 10 gp |'
			)
		],
		[
			'a price list in Italian, one line each',
			lines(
				'- Corda 1 mo',
				'- Torcia 1 mr',
				'- Lanterna 5 mo',
				'- Pugnale 2 mo',
				'- Scudo 10 mo',
				'- Sella 8 mo'
			)
		],
		[
			'a weapon table whose header names the figures',
			lines(
				'| Arma | Danni | Costo |',
				'| --- | --- | --- |',
				'| Spada | 1d8 | 15 |',
				'| Ascia | 1d10 | 20 |',
				'| Mazza | 1d6 | 5 |',
				'| Arco | 1d8 | 25 |',
				'| Lancia | 1d6 | 1 |'
			)
		],
		[
			'a long list of stat terms',
			lines(...Array.from({ length: 16 }, (_, i) => `Brute ${i}: AC 12, HP ${10 + i}, +3, 1d6`))
		],
		[
			'a price list with a line saying how to read it',
			lines(
				'The smith of the lower town sells these, and prices are given in silver.',
				'',
				...['Nail', 'Hinge', 'Spur', 'Horseshoe', 'Chain', 'Anvil', 'Plough', 'Sickle'].flatMap(
					(ware, i) => [
						`- ${ware}, forged to order ${i + 2} sp`,
						`- ${ware}, second hand ${i + 1} sp`
					]
				)
			)
		],
		[
			'a list of wares, each described in a sentence beside its price',
			lines(
				...['Nail', 'Hinge', 'Spur', 'Horseshoe', 'Chain', 'Anvil', 'Plough', 'Sickle'].map(
					(ware, i) => `- ${ware}: forged to order by the smith of the lower town, ${i + 2} sp.`
				)
			)
		]
	])('is sure of %s', (_, body) => {
		expect(rulesTier(body)).toBe('sure');
	});

	it.each([
		[
			'a price table followed by the story of the town, a third of the page',
			lines(
				'| Ware | Cost |',
				'| --- | --- |',
				...[
					'Rope',
					'Torch',
					'Lantern',
					'Dagger',
					'Shield',
					'Saddle',
					'Tent',
					'Flask',
					'Oar',
					'Net',
					'Sail',
					'Keel',
					'Anchor',
					'Hook'
				].map((ware, i) => `| ${ware} | ${i + 1} gp |`),
				'',
				'Nobody in Ferrow talks about the winter the river stood still.',
				'The chandler lost two sons on the ice and keeps their boots by the door.'
			)
		],
		[
			'una tabella di prezzi seguita da quel che si dice in paese',
			lines(
				...[
					'Corda',
					'Torcia',
					'Lanterna',
					'Pugnale',
					'Scudo',
					'Sella',
					'Tenda',
					'Otre',
					'Remo',
					'Rete',
					'Vela',
					'Chiglia',
					'Ancora',
					'Amo',
					'Botte',
					'Sacco'
				].map((ware, i) => `- ${ware} ${i + 1} mo`),
				'',
				'Nessuno a Ferrara Vecchia parla dell’inverno in cui il fiume si fermò.',
				'Il candelaio perse due figli sul ghiaccio e tiene i loro stivali alla porta.'
			)
		],
		[
			'a price table followed by what people say, as a list',
			lines(
				'| Ware | Cost |',
				'| --- | --- |',
				...['Rope', 'Torch', 'Lantern', 'Dagger', 'Shield', 'Saddle', 'Tent', 'Flask', 'Oar'].map(
					(ware, i) => `| ${ware} | ${i + 1} gp |`
				),
				'',
				'- Nobody in Ferrow talks about the winter the river stood still.',
				'- The chandler lost two sons on the ice and keeps their boots.'
			)
		],
		[
			'a whole book in one file: many tables and, among them, pages of the world',
			lines(
				...Array.from({ length: 400 }, (_, i) => `| Ware ${i} | ${i + 1} gp |`),
				'',
				...Array.from(
					{ length: 30 },
					(_, i) => `The ${i}th warden of the marsh kept the causeway open through a bad spring.`
				)
			)
		],
		[
			'a page of rules written out in sentences, thick with dice and terms',
			lines(
				'A grapple takes an attack roll, and on a hit the target makes a saving throw, DC 12.',
				'A shove pushes 5 feet and deals 1d4 damage if a wall stands behind the target.',
				'Falling deals 1d6 damage for every 10 feet, to a maximum of 20d6.',
				'A long rest gives back every hit point and half of the spent dice.',
				'Climbing without a rope calls for a check at DC 15, or DC 10 with one.',
				'Poison of the marsh deals 2d6 damage and allows a saving throw, DC 13.'
			)
		],
		[
			'a catalogue of small things, no figure in it',
			lines(
				'Small wonders of the salt market',
				...THINGS.map((name) => `${name} (C): a trinket sailors buy to keep their hands warm.`)
			)
		],
		[
			'un catalogo a punti, con i nomi in grassetto',
			lines(
				...THINGS.map((name) => `- **${name}.** Oggetto comune, usato dai marinai della costa.`)
			)
		],
		[
			'a catalogue laid out as a table',
			lines(
				'| Thing | What it does |',
				'| --- | --- |',
				...THINGS.map((name) => `| ${name} | Glows when rain comes near the coast |`)
			)
		],
		[
			'a catalogue that says what each thing is and has',
			lines(
				...THINGS.map((name) => `${name} (C): a trinket that is always warm and has a silver rim.`)
			)
		],
		[
			'un catalogo che dice che cosa ogni oggetto è',
			lines(
				...THINGS.map((name) => `${name}: un oggetto che è sempre tiepido e ha il bordo dorato.`)
			)
		],
		[
			'a catalogue whose lines a PDF broke in two',
			lines(
				...THINGS.flatMap((name) => [
					`${name} (C): a trinket sailors buy at the harbour market when the`,
					'spring tide turns and the boats come home for the season.'
				])
			)
		],
		[
			'a catalogue whose bold names lost their bold',
			lines(...THINGS.map((name) => `${name}. A trinket sailors buy at the market for luck.`))
		],
		[
			'a catalogue in bullets that starts its names in lower case',
			lines(
				...THINGS.map((name) => `- ${name.toLowerCase()}: a trinket sailors buy at the market.`)
			)
		],
		[
			'a catalogue whose bullets are glyphs, as a PDF draws them',
			lines(...THINGS.map((name) => `\u2022 ${name}: a trinket sailors buy at the market.`))
		],
		[
			'a catalogue parted by dashes with no space',
			lines(...THINGS.map((name) => `${name}\u2014a trinket sailors buy at the market.`))
		],
		[
			'a catalogue of one thing in many kinds, told apart in brackets',
			lines(...THINGS.map((kind) => `Charm (${kind}): a trinket sailors buy at the market.`))
		]
	])('lists as a maybe %s', (_, body) => {
		expect(rulesTier(body)).toBe('maybe');
	});

	it.each([
		[
			'a page about somebody, prices and all',
			lines(
				'Mira has run the ferry for twenty years, and she is the last who knows the sandbanks.',
				'A crossing costs 2 cp, a horse 1 sp. Her son wants the oars and she is not sure he will.',
				'When the flood came she was the only one who had a boat on the right side of the river.'
			)
		],
		[
			'una pagina su un luogo, con qualche prezzo',
			lines(
				'La locanda del Guado è la più vecchia della valle, e Berta la tiene da quando il marito è partito.',
				'Una stanza costa 5 ma a notte, il vino 1 ma. Chi ha fretta dorme nella stalla per 2 mr.',
				'Nessuno in paese vuole dire che cosa è successo nella cantina.'
			)
		],
		[
			'a place in an adventure with its stat block',
			lines(
				'The crypt is cold and the air smells of wax. Three niches are cut in the north wall.',
				'The sexton was buried here with his keys, and his ghost has not left them.',
				'If the party opens the middle niche he rises and asks who has come.',
				'Ghost: AC 11, HP 45, +5 to hit, 4d6 damage.'
			)
		],
		[
			'a session log with dice, hit points and coins',
			lines(
				'## Session 4',
				'- The gate ambush: 1d20+5 to hit, Bram took 2d6 damage, HP 14.',
				'- We looted 40 gp, 12 sp and a ring.',
				'- Saving throw DC 15 at the bridge, Mira lost 7 HP.',
				'- Long rest at the mill, 5 gp for the rooms.',
				'- Attack roll 1d20+3 on the miller, AC 12.'
			)
		],
		[
			'a log of the table with no session heading, told by those who played it',
			lines(
				'We hit the gate at dusk, 1d20+5, and Bram took 2d6 damage.',
				'Then we looted 40 gp and 12 sp from the captain.',
				'Our cleric failed a DC 15 saving throw and we lost 7 HP.',
				'We paid the miller 5 gp and took a long rest.',
				'In the morning we rolled 1d20+3 against the hound.',
				'We left 2 gp behind for the trouble.'
			)
		],
		[
			'un diario di sessione con dadi e monete',
			lines(
				'Sessione 3',
				'- Agguato al ponte: 1d20+5 per colpire, Bram subisce 2d6 danni, PF 14.',
				'- Bottino: 40 mo, 12 ma e un anello.',
				'- Tiro salvezza CD 15 sul molo, Mira perde 7 punti ferita.',
				'- Riposo lungo al mulino, 5 mo per le stanze.',
				'- Tiro per colpire 1d20+3 sul mugnaio, CA 12.'
			)
		],
		[
			'un racconto della partita senza intestazione',
			lines(
				'Siamo arrivati al ponte al tramonto, 1d20+5, e Bram ha preso 2d6 danni.',
				'Abbiamo preso 40 mo e 12 ma dal capitano delle guardie.',
				'Il nostro chierico fallì il tiro salvezza CD 15 e perdemmo 7 PF.',
				'Pagammo il mugnaio 5 mo e facemmo un riposo lungo.',
				'Al mattino tirammo 1d20+3 contro il mastino del mulino.',
				'Lasciammo 2 mo per il disturbo e ripartimmo.'
			)
		],
		[
			'a gazetteer that tells of its people, figures and all',
			lines(
				...['Mira', 'Berto', 'Ossa', 'Tullio', 'Nadia', 'Corvin'].map(
					(name, i) =>
						`- ${name} is a ferrier who lives by the weir, has ${i + 2} children and wants ${i + 3} gp for a shoe (AC 1${i}).`
				)
			)
		],
		['three prices, too little to tell', lines('- Ale 2 cp', '- Bread 1 cp', '- Room 5 sp')],
		[
			'a short list of things, one line each',
			lines(...THINGS.slice(0, 19).map((name) => `${name}: a trinket sailors buy at the market.`))
		],
		[
			'what two people say to each other, however long',
			lines(
				...THINGS.flatMap((thing) => [
					`Mira: take the ${thing} down to the ferry before dark.`,
					`Berto: the ${thing} stays here until somebody pays.`
				])
			)
		],
		[
			'a story in short sentences, its lines broken by a PDF',
			lines(
				'Nobody at the ford would say who had taken the',
				...THINGS.map(
					(name) => `${name.toLowerCase()}. The men waited by the ferry, then asked for the`
				)
			)
		],
		[
			'paragraphs that each open with a sentence of eight words',
			lines(
				...THINGS.map((name) => `The keeper sold the ${name} at dawn. Rain came from the hills.`)
			)
		],
		[
			'a catalogue between many short lines that name nothing',
			lines(...THINGS.flatMap((name) => [`${name}: a trinket sailors buy at the market.`, 'Sold']))
		],
		[
			'a catalogue under the long story of its market',
			lines(
				...THINGS.map((name) => `${name}: a trinket sailors buy at the market.`),
				'Nobody in Ferrow remembers who first carved these things, or for whom they did. '.repeat(
					20
				)
			)
		],
		[
			'a list of people told by what they want',
			lines(
				...THINGS.map((name) => `${name}: a ferrier of the lower ford, wants a boat of her own.`)
			)
		],
		['a page with no text', '']
	])('leaves %s', (_, body) => {
		expect(rulesTier(body)).toBeNull();
	});
});

describe('a page titled as rules', () => {
	const fog = lines(
		'Nella nebbia fitta la visibilità è di cinque passi. Chi cerca di orientarsi tira',
		'Sopravvivenza con difficoltà 15; un fallimento fa perdere un’ora.'
	);

	it.each([
		'Regole della nebbia',
		'Le regole del porto',
		'Regolamento',
		'Rules',
		'House rules',
		'Fog rules',
		'Homebrew rules for travel',
		'Regole della casa'
	])('is at least asked about: %s', (title) => {
		expect(rulesTier(fog, title)).toBe('maybe');
	});

	it.each(['Brumaferro', 'The Rulers of the Coast', 'Il regno', 'La regola del silenzio'])(
		'says nothing of other titles: %s',
		(title) => {
			expect(rulesTier(fog, title)).toBeNull();
		}
	);

	it('never takes the log of a session', () => {
		expect(rulesTier(lines('## Sessione 4', 'Abbiamo discusso le regole.'), 'Regole')).toBeNull();
	});
});

it('says nothing of a page titled as rules that holds no rule of a game', () => {
	const lore = 'Nessuno accende un faro di notte senza il permesso del maestro della Gilda.';
	expect(rulesTier(lore, 'Regole della Gilda')).toBeNull();
	expect(rulesTier('Chi non paga perde un dado di vantaggio al tiro.', 'Regole della Gilda')).toBe(
		'maybe'
	);
});
