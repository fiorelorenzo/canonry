/**
 * What a GM might type into the table's search about the public corpora, for
 * `search-quiet-sweep.ts`: a description or a misspelt name with words the right page holds, and
 * things none of them holds. Written from the pages before any score was read, and kept apart
 * from `table-queries.ts`, which the floor was chosen on. Private corpora keep theirs beside
 * their pages (`table-queries.json`), outside the repository.
 */

/** A query and words of which the right row holds one. No words: nothing answers it. */
export type QuietQuery = [query: string, ...facts: string[]];

export const QUIET_QUERIES: Record<'tavern' | 'atlante' | 'bassa', QuietQuery[]> = {
	tavern: [
		['the duchy with the enchanted forest', 'Forest of Bigue'],
		['the woman floating in black smoke', 'spider silk'],
		['the necromancer in the old tower', 'necromantic arts'],
		['the city where the streets are full of protesters', 'demanding secession'],
		['the creatures abducted from the mountains in cages', 'Razorback'],
		['the man pinned under the rubble', 'pinned under'],
		['two gold to check the basement', 'Two Gold'],
		['the god edicts that stop adventurers dying', 'Holy Edicts'],
		['the sign about the adventure tours', 'Adventure Tours'],
		['the half built altar in the cave', 'Blasphemous Altar'],
		['where the adventurers eat at the end', 'White Gryphon'],
		['the skeletons that never run out', 'nigh-infinite'],
		['Aelea the necromancer', 'Aelae'],
		['the forest of Bigu', 'Bigue'],
		['the walls that bleed', 'bleed'],
		['the dragon who hoards cheese'],
		['the clockwork owl of Vessimer'],
		['the lighthouse keeper'],
		['the pirate captain with one eye'],
		['the salt tax riots'],
		['the royal astronomer'],
		['the frozen harbour'],
		['the vampire barber'],
		['the thieves guild initiation'],
		['the mermaid queen'],
		['the clockmaker apprentice'],
		['the desert caravan'],
		['the school of wizardry'],
		['the gladiator arena'],
		['the railway station']
	],
	atlante: [
		['la città costruita sulla scogliera', 'Porto Verticale'],
		['the machine that moves the bridges', 'Telaio delle Rotte', 'Route Loom'],
		['chi si occupa del telaio', 'Aster'],
		['la piccola figura di carta che ruba i ricordi', 'Emissario d', 'Ink Envoy'],
		['the little paper person in the orchestra', 'Ink Envoy'],
		['the villain who binds books', 'Binder'],
		['the dance that never ends', 'repeat their steps', 'ripetere i passi', 'ballo'],
		['the bridge guardian hero', 'bridge guardian'],
		['la volpe dei sentieri perduti', 'volpe dei sentieri perduti'],
		['the collector of stories', 'collector of stories'],
		['il fabbro dei vetri opachi', 'Orimanto'],
		['the comet courier', 'comet courier'],
		['the market where wishes are lost', 'Lost Wishes'],
		['how many energy points a hero starts with', 'Energy 6'],
		['Aster e le bussole', 'Aster'],
		['Orimando', 'Orimanto'],
		['the dragon under the mountain'],
		['la stazione dei treni'],
		['il vescovo di Montegrigio'],
		['the clockwork owl of Vessimer'],
		['la regina delle api'],
		['the vampire barber'],
		['il frutteto cremisi'],
		['the salt tax riots'],
		["il pappagallo dell'oracolo"],
		['the pirate fleet'],
		['la peste delle rane'],
		['the haunted windmill'],
		['il torneo di scacchi'],
		['the submarine captain']
	],
	bassa: [
		['il prete amico d’infanzia', 'Don Luca'],
		["l'avvocato che cura il testamento", 'Cesare Lussu'],
		['l’uomo che vuole comprare la barca', 'Emilio Paci'],
		['la grotta che visitano i turisti', 'Bue Marino'],
		['le luci strane nella pineta', 'pineta'],
		['la pagina strappata', 'strappata'],
		['le sparizioni nell’archivio del giornale', 'Gazzetta'],
		['Lussu l’avocato', 'Cesare Lussu'],
		['il faro abbandonato'],
		['la regina delle api'],
		['il vescovo di Montegrigio'],
		['la stazione dei treni'],
		['un drago sotto la montagna'],
		['il mercato dei tappeti volanti'],
		['la corte del re'],
		['the clockwork owl'],
		['lo spazzacamino'],
		['il circo itinerante']
	]
};

/** Invented rules pages for the sample world, which has none, and what a GM asks of them
 * (LOR-2090's pages, listed apart on the table's screen). Written after the threshold was chosen
 * and before any score was read. */
export const RULES_PAGES: [title: string, body: string][] = [
	[
		'Poisons',
		'Whoever swallows nightshade rolls against Constitution. On a failure they cannot act for an hour. An antidote brewed within that hour ends the effect.'
	],
	[
		'Falling',
		'A fall of up to three metres costs nothing. Every further three metres costs one wound. Landing in water halves the wounds.'
	],
	[
		'Grappling',
		'To seize someone, roll Strength against their Strength or Agility. A seized character cannot move away and attacks at a disadvantage.'
	],
	[
		'Resting',
		'A night of sleep in a warm bed heals one wound. Sleeping rough heals nothing, and in freezing weather costs one point of stamina.'
	],
	[
		'Bribes',
		'A guard takes a bribe on a roll against Presence, at advantage if the sum is a week of their pay. A refused bribe is remembered.'
	],
	[
		'Ice and sailing',
		'A ship caught in pack ice rolls its hull every day. Three failures crush it. Cutting a channel takes ten people one day for each league.'
	],
	[
		'Debts',
		'A loan from a merchant bank accrues one tenth each month. After three missed months the debt may be sold to a collector.'
	],
	[
		'Initiative',
		'At the start of a fight each side rolls once. The higher side acts first, then the sides alternate until everyone has acted.'
	],
	[
		'Darkness',
		'Without a light, ranged attacks are impossible and sight rolls are made at a disadvantage. A lantern lights six metres.'
	],
	[
		'Drinking contests',
		'Each round every drinker rolls against Constitution, one harder than the last. Whoever fails falls asleep where they sit.'
	],
	[
		'Reputation',
		'Each district keeps its own opinion of a character, from minus three to plus three, added to rolls of Presence made there.'
	],
	[
		'Chases',
		'A chase lasts until the gap reaches five or zero. Each turn both roll Agility, and the winner moves the gap one step.'
	]
];

export const RULES_QUERIES: [query: string, ...titles: string[]][] = [
	['how long does nightshade last', 'Poisons'],
	['quanto danno fa una caduta', 'Falling'],
	['can a held character attack', 'Grappling'],
	['come si guariscono le ferite dormendo', 'Resting'],
	['corrompere una guardia', 'Bribes'],
	['what happens to a ship stuck in the ice', 'Ice and sailing'],
	['interessi sui prestiti', 'Debts'],
	['who acts first in combat', 'Initiative'],
	['how far does a lantern light', 'Darkness'],
	['gara di bevute', 'Drinking contests'],
	['how does a district feel about a character', 'Reputation'],
	['inseguimento a piedi', 'Chases'],
	['antidote', 'Poisons'],
	['sleeping outside in winter', 'Resting'],
	['shooting in the dark', 'Darkness'],
	['selling an unpaid debt', 'Debts'],
	['mounted combat'],
	['casting a spell while wounded'],
	['identifying a magic item'],
	['disarming a trap'],
	['flying creatures'],
	['madness and sanity'],
	['forging armour'],
	['gaining a level'],
	['combattere in sella'],
	['lanciare incantesimi'],
	['scassinare una serratura'],
	['addestrare un animale'],
	['the price of a horse'],
	['come si impara una lingua'],
	['weather table'],
	['the printing press']
];
