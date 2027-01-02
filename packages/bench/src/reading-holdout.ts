/**
 * Sentences the reading pass was never tuned on (LOR-1299): written before the prompt and the
 * checks were changed, and reported apart from the eval, so a gain that is only a fit to the eval
 * shows as none here. Do not tune against them; write new ones instead.
 */
import type { ReadingCase, ReadingEntity, ReadingWorld } from '@canonry/eval';

function world(
	id: string,
	locale: 'en' | 'it',
	entities: ReadingEntity[],
	cases: ReadingCase[]
): ReadingWorld {
	return { id, name: id, locale, entities, cases, contradictions: [] };
}

/** A case whose one expected claim, if any, is read from `sentence`. */
function held(
	id: string,
	entry: string,
	body: string,
	expected: [subject: string, predicate: string, object: string, sentence: string] | null = null,
	drafts: string[] = []
): ReadingCase {
	const expect = expected
		? [{ subject: expected[0], predicate: expected[1], object: expected[2], sentence: expected[3] }]
		: [];
	return { id, entry, body, expect, drafts, rationale: 'held out' };
}

const english = world(
	'holdout',
	'en',
	[
		{ slug: 'dara', name: 'Dara Moss', kind: 'character' },
		{ slug: 'tobin', name: 'Tobin Reeve', kind: 'character' },
		{ slug: 'ysera', name: 'Lady Ysera Holm', kind: 'character' },
		{ slug: 'gullport', name: 'Gullport', kind: 'place' },
		{ slug: 'lamp-house', name: 'The Lamp House', kind: 'place' },
		{ slug: 'syndicate', name: 'The Salt Syndicate', kind: 'faction' },
		{ slug: 'tidewatch', name: 'The Tidewatch', kind: 'faction' },
		{ slug: 'key', name: 'The Brass Key', kind: 'item' }
	],
	[
		held(
			'title-fragment',
			'dara',
			'Quartermaster of the docks. She answers for every crate [[Tobin Reeve]] lands.'
		),
		held('state', 'tobin', 'He has been exiled since the spring floods.', [
			'Tobin Reeve',
			'status',
			'exiled',
			'He has been exiled since the spring floods.'
		]),
		held('owner', 'key', 'It belongs to [[Lady Ysera Holm]], who keeps it on a chain.', [
			'Lady Ysera Holm',
			'owns',
			'The Brass Key',
			'It belongs to [[Lady Ysera Holm]], who keeps it on a chain.'
		]),
		held('short-name', 'lamp-house', 'A chandlery on the north quay. The Syndicate pays its rent.'),
		held(
			'titled-stranger',
			'tidewatch',
			'They take their orders from the Master of Tolls, Ferran Oake.',
			null,
			['Ferran Oake']
		),
		held('hearsay', 'gullport', '[[Tobin Reeve]] was born here, or so the fishwives say.'),
		held('denial', 'dara', 'She is not dead, whatever the rumours were.'),
		held(
			'new-faction',
			'ysera',
			'She leads the Ravens, a company that arrived last autumn.',
			null,
			['Ravens']
		)
	]
);

const italian = world(
	'holdout-it',
	'it',
	[
		{ slug: 'dara', name: 'Dara Moss', kind: 'character' },
		{ slug: 'tobin', name: 'Tobin Reeve', kind: 'character' },
		{ slug: 'ysera', name: 'Donna Ysera Holm', kind: 'character' },
		{ slug: 'gullport', name: 'Portogabbiano', kind: 'place' },
		{ slug: 'lamp-house', name: 'La Casa della Lanterna', kind: 'place' },
		{ slug: 'syndicate', name: 'Il Sindacato del Sale', kind: 'faction' },
		{ slug: 'tidewatch', name: 'La Guardia di Marea', kind: 'faction' },
		{ slug: 'key', name: "La Chiave d'Ottone", kind: 'item' }
	],
	[
		held(
			'title-fragment',
			'dara',
			'Capitana del porto vecchio. Risponde di ogni cassa che [[Tobin Reeve]] scarica.'
		),
		held('state', 'tobin', 'È in esilio dalle piene di primavera.', [
			'Tobin Reeve',
			'status',
			'in esilio',
			'È in esilio dalle piene di primavera.'
		]),
		held('owner', 'key', 'Appartiene a [[Donna Ysera Holm]], che la porta al collo.', [
			'Donna Ysera Holm',
			'owns',
			"La Chiave d'Ottone",
			'Appartiene a [[Donna Ysera Holm]], che la porta al collo.'
		]),
		held(
			'short-name',
			'lamp-house',
			"Bottega di candele sul molo nord. Il Sindacato ne paga l'affitto."
		),
		held(
			'titled-stranger',
			'tidewatch',
			'Prendono ordini dal Maestro dei Pedaggi, Ferran Oake.',
			null,
			['Ferran Oake']
		),
		held('hearsay', 'gullport', 'Qui sarebbe nato [[Tobin Reeve]], a sentire le pescivendole.'),
		held(
			'new-faction',
			'ysera',
			'Guida lei i Corvi, una compagnia arrivata lo scorso autunno.',
			null,
			['Corvi']
		)
	]
);

export const holdoutWorlds: readonly ReadingWorld[] = [english, italian];

/** A case that states no claim between entries the world has, only names it does not have. */
const names = (id: string, entry: string, body: string, drafts: string[]): ReadingCase =>
	held(id, entry, body, null, drafts);

/**
 * New names where a word list can mistake them (LOR-1299): after "a", "ad", "da", "di", "of" and
 * "at", names that are also determiners ("Nell", "Al"), and places a character's own name ends
 * with ("of Greyford"). Written before the refusals were changed for them.
 */
const englishNames = world(
	'holdout-names',
	'en',
	[
		{ slug: 'mira', name: 'Mira Coll', kind: 'character' },
		{ slug: 'rowan', name: 'Ser Rowan of Greyford', kind: 'character' },
		{ slug: 'saltcrook', name: 'Saltcrook', kind: 'place' },
		{ slug: 'guild', name: 'The Oar Guild', kind: 'faction' },
		{ slug: 'horn', name: 'The Tin Horn', kind: 'item' }
	],
	[
		names('debt', 'mira', 'She owes money to Al Brandt.', ['Al Brandt']),
		names('raised', 'mira', 'She was raised by Nell at the old mill.', ['Nell']),
		names('home', 'mira', 'She lives at Dunmarrow.', ['Dunmarrow']),
		names('owner', 'horn', 'It belongs to Al.', ['Al']),
		names('friend', 'mira', 'She is a friend of Dell Hartley.', ['Dell Hartley']),
		names('road', 'saltcrook', 'The road from here leads to Greyford.', ['Greyford']),
		names('tribute', 'guild', 'They pay tribute to the Lady of Harrowmere, Ysolde Ashby.', [
			'Ysolde Ashby',
			'Harrowmere'
		]),
		names('room', 'mira', 'She keeps a room in a town called Vellmar.', ['Vellmar']),
		names('listed', 'guild', 'They answer to the Lantern, Odo Marsh and the harbourmaster.', [
			'Lantern',
			'Odo Marsh'
		]),
		names('born', 'rowan', 'He was born at Ashby Cross, a day from here.', ['Ashby Cross'])
	]
);

const italianNames = world(
	'holdout-names-it',
	'it',
	[
		{ slug: 'mira', name: 'Mira Colli', kind: 'character' },
		{ slug: 'lucia', name: 'Dama Lucia di Borgo', kind: 'character' },
		{ slug: 'saltacroce', name: 'Saltacroce', kind: 'place' },
		{ slug: 'gilda', name: 'La Gilda del Remo', kind: 'faction' },
		{ slug: 'corno', name: 'Il Corno di Latta', kind: 'item' }
	],
	[
		names('home', 'mira', 'Vive a Vellmar.', ['Vellmar']),
		names('debt', 'mira', 'Deve dei soldi a Corvo.', ['Corvo']),
		names('owner', 'corno', 'Appartiene a Ferran Oake.', ['Ferran Oake']),
		names('born', 'mira', 'È nata ad Altavilla.', ['Altavilla']),
		names('orders', 'gilda', 'Prendono ordini da Nella Serra.', ['Nella Serra']),
		names('sister', 'mira', 'È la sorella di Al.', ['Al']),
		names('answers', 'gilda', 'Rispondono a Ferran Moro, Capitano del porto.', ['Ferran Moro']),
		names('road', 'saltacroce', 'Da qui si arriva a Borgo in un giorno.', ['Borgo']),
		names('mill', 'mira', 'Lavora al mulino di Dell.', ['Dell']),
		names('letters', 'mira', 'Scrive ogni mese a un certo Nello Fini, a Rivalta.', [
			'Nello Fini',
			'Rivalta'
		])
	]
);

export const holdoutNameWorlds: readonly ReadingWorld[] = [englishNames, italianNames];

/** A case whose sentence says who owns something, or one that looks as if it did and does not. */
const owns = (
	id: string,
	entry: string,
	body: string,
	pair: [owner: string, owned: string, sentence?: string] | null
): ReadingCase => held(id, entry, body, pair ? [pair[0], 'owns', pair[1], pair[2] ?? body] : null);

/**
 * Ownership as a GM writes it (LOR-1299): a noun ("padrona di"), a relative clause, "è di",
 * "possiede", "tiene", "mistress of"; and four sentences that only look like it, two of them "è di"
 * and "tiene" in another sense, and "run by". Written before the pass was changed for it.
 */
const italianOwnership = world(
	'holdout-owns-it',
	'it',
	[
		{ slug: 'livia', name: 'Livia Sarti', kind: 'character' },
		{ slug: 'ottavio', name: 'Ottavio Brera', kind: 'character' },
		{ slug: 'emporio', name: "L'Emporio del Faro", kind: 'place' },
		{ slug: 'fonderia', name: 'La Fonderia Vecchia', kind: 'place' },
		{ slug: 'torre', name: 'La Torre Scura', kind: 'place' },
		{ slug: 'spada', name: 'La Lama di Vetro', kind: 'item' }
	],
	[
		owns(
			'padrona-di',
			'livia',
			"È la padrona dell'[[Emporio del Faro]] da quando il marito è partito.",
			['Livia Sarti', "L'Emporio del Faro"]
		),
		owns(
			'cui-padrone',
			'spada',
			'Una lama il cui padrone è [[Ottavio Brera]], che non la sfodera mai.',
			['Ottavio Brera', 'La Lama di Vetro']
		),
		owns('e-di', 'fonderia', "Dal giorno dell'asta è di [[Livia Sarti]].", [
			'Livia Sarti',
			'La Fonderia Vecchia'
		]),
		owns('possiede', 'ottavio', 'Possiede [[La Torre Scura]] e due magazzini lungo il fiume.', [
			'Ottavio Brera',
			'La Torre Scura'
		]),
		// LOR-2277: keeping is not owning.
		held('tiene', 'emporio', 'Lo tiene [[Ottavio Brera]] da vent’anni, e i conti li fa lui.', [
			'Ottavio Brera',
			'keeps',
			"L'Emporio del Faro",
			'Lo tiene [[Ottavio Brera]] da vent’anni, e i conti li fa lui.'
		]),
		owns(
			'gestita',
			'fonderia',
			'È gestita da [[Ottavio Brera]] per conto di certi mercanti del sud.',
			null
		),
		owns('di-guardia', 'torre', 'Stanotte è di guardia [[Livia Sarti]].', null),
		owns('tiene-docchio', 'ottavio', "Da settimane tiene d'occhio [[La Fonderia Vecchia]].", null)
	]
);

const englishOwnership = world(
	'holdout-owns',
	'en',
	[
		{ slug: 'ada', name: 'Ada Thorne', kind: 'character' },
		{ slug: 'piers', name: 'Piers Ashcombe', kind: 'character' },
		{ slug: 'foundry', name: 'The Old Foundry', kind: 'place' },
		{ slug: 'lantern', name: 'The Green Lantern', kind: 'place' },
		{ slug: 'blade', name: 'The Glass Blade', kind: 'item' }
	],
	[
		owns(
			'mistress-of',
			'ada',
			'She is the mistress of [[The Green Lantern]] and sleeps above it.',
			['Ada Thorne', 'The Green Lantern']
		),
		owns('master', 'blade', 'A knife whose master is [[Piers Ashcombe]], who never draws it.', [
			'Piers Ashcombe',
			'The Glass Blade'
		]),
		owns(
			'outright',
			'foundry',
			'[[Ada Thorne]] has held the deed to it outright since the auction.',
			['Ada Thorne', 'The Old Foundry']
		),
		owns(
			'run-by',
			'lantern',
			'It is run by [[Piers Ashcombe]] on behalf of some southern traders.',
			null
		)
	]
);

export const holdoutOwnershipWorlds: readonly ReadingWorld[] = [italianOwnership, englishOwnership];
