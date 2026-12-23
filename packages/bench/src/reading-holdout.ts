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
