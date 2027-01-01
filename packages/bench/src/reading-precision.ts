/**
 * A link states only what its sentence states (LOR-2277). A GM read "sorge a sud di Cairnmouth" as
 * "part of Cairnmouth" and "La tiene Mother Sennah" as "owned by", and stopped trusting the page.
 * Per language, sentences about directions, nearness, custody, residence, work, birth and death,
 * rumours, negations, the past, plans, questions and hypotheticals, each with the links it states
 * and no others. A wrong link costs more than a missed one, so most of them state none.
 */
import type { ReadingCase, ReadingEntity, ReadingWorld } from '@canonry/eval';

const ENTITIES: Record<'en' | 'it', ReadingEntity[]> = {
	en: [
		{ slug: 'aldric', name: 'Aldric Vane', kind: 'character', aliases: ['Aldric'] },
		{ slug: 'sennah', name: 'Mother Sennah', kind: 'character', aliases: ['Sennah'] },
		{ slug: 'mira', name: 'Mira Coll', kind: 'character', aliases: ['Mira'] },
		{ slug: 'tobin', name: 'Tobin Reeve', kind: 'character', aliases: ['Tobin'] },
		{ slug: 'cairnmouth', name: 'Cairnmouth', kind: 'place' },
		{ slug: 'reach', name: 'The Sable Reach', kind: 'place' },
		{ slug: 'rat', name: 'The Gilded Rat', kind: 'place' },
		{ slug: 'lighthouse', name: 'Salt Point Lighthouse', kind: 'place' },
		{ slug: 'oakhaven', name: 'Oakhaven', kind: 'place' },
		{ slug: 'tidewatch', name: 'The Tidewatch', kind: 'faction' },
		{ slug: 'key', name: 'The Brass Key', kind: 'item' },
		{ slug: 'bell', name: 'The Drowned Bell', kind: 'item' }
	],
	it: [
		{ slug: 'aldric', name: 'Aldric Vane', kind: 'character', aliases: ['Aldric'] },
		{ slug: 'sennah', name: 'Madre Sennah', kind: 'character', aliases: ['Sennah'] },
		{ slug: 'mira', name: 'Mira Colli', kind: 'character', aliases: ['Mira'] },
		{ slug: 'tobin', name: 'Tobin Reeve', kind: 'character', aliases: ['Tobin'] },
		{ slug: 'cairnmouth', name: 'Cairnmouth', kind: 'place' },
		{ slug: 'costa', name: 'La Costa Nera', kind: 'place' },
		{ slug: 'ratto', name: 'Il Ratto Dorato', kind: 'place' },
		{ slug: 'faro', name: 'Il Faro di Capo Sale', kind: 'place' },
		{ slug: 'altofonte', name: 'Altofonte', kind: 'place' },
		{ slug: 'guardia', name: 'La Guardia di Marea', kind: 'faction' },
		{ slug: 'chiave', name: "La Chiave d'Ottone", kind: 'item' },
		{ slug: 'campana', name: 'La Campana Sommersa', kind: 'item' }
	]
};

type Claim = [subject: string, predicate: string, object: string];

/** One sentence, the entry it is written in and every claim it states. */
function say(id: string, entry: string, body: string, ...claims: Claim[]): ReadingCase {
	return {
		id,
		entry,
		body,
		expect: claims.map(([subject, predicate, object]) => ({
			subject,
			predicate,
			object,
			sentence: body
		})),
		drafts: [],
		rationale: id.replace(/-\d+$/, '')
	};
}

function world(locale: 'en' | 'it', cases: ReadingCase[]): ReadingWorld {
	const id = `precision-${locale}`;
	return { id, name: id, locale, entities: ENTITIES[locale], cases, contradictions: [] };
}

const A = 'Aldric Vane';

const english = world('en', [
	say('direction-1', 'lighthouse', 'It rises south of [[Cairnmouth]].'),
	say(
		'direction-2',
		'lighthouse',
		'The lighthouse stands two days up the coast from [[Cairnmouth]].'
	),
	say('direction-3', 'oakhaven', 'Oakhaven lies north of [[The Sable Reach]].'),
	say('direction-4', 'rat', 'East of [[Salt Point Lighthouse]] stands The Gilded Rat.'),
	say('direction-5', 'oakhaven', 'The road from Oakhaven to [[Cairnmouth]] runs west.'),
	say('near-1', 'rat', 'The Gilded Rat is near [[Cairnmouth]].'),
	say('near-2', 'lighthouse', 'It stands a mile outside [[Cairnmouth]].'),
	say('near-3', 'oakhaven', 'Oakhaven borders [[The Sable Reach]].'),
	say('near-4', 'aldric', 'Aldric often walks past [[The Gilded Rat]].'),
	say('inside-1', 'rat', 'The Gilded Rat is in [[Cairnmouth]].', [
		'The Gilded Rat',
		'part_of',
		'Cairnmouth'
	]),
	say('inside-2', 'oakhaven', 'Oakhaven is a village in [[The Sable Reach]].', [
		'Oakhaven',
		'part_of',
		'The Sable Reach'
	]),
	say('custody-1', 'key', '[[Mother Sennah]] keeps it.', [
		'Mother Sennah',
		'keeps',
		'The Brass Key'
	]),
	say('custody-2', 'lighthouse', '[[Mother Sennah]] looks after it.', [
		'Mother Sennah',
		'keeps',
		'Salt Point Lighthouse'
	]),
	say('custody-3', 'key', 'The Brass Key is held by [[Tobin Reeve]] until the council meets.', [
		'Tobin Reeve',
		'keeps',
		'The Brass Key'
	]),
	say('custody-4', 'bell', '[[Mira Coll]] guards The Drowned Bell.', [
		'Mira Coll',
		'keeps',
		'The Drowned Bell'
	]),
	say('custody-5', 'key', 'It belongs to [[Aldric Vane|Aldric]].', [A, 'owns', 'The Brass Key']),
	say('custody-6', 'mira', 'Mira owns [[The Gilded Rat]].', [
		'Mira Coll',
		'owns',
		'The Gilded Rat'
	]),
	say('custody-7', 'sennah', 'She runs [[The Gilded Rat]] for its owner.', [
		'Mother Sennah',
		'works_at',
		'The Gilded Rat'
	]),
	say('residence-1', 'aldric', 'Aldric lives in [[Cairnmouth]].', [A, 'located_in', 'Cairnmouth']),
	say('residence-2', 'aldric', 'He sleeps at [[The Gilded Rat]] these days.', [
		A,
		'located_in',
		'The Gilded Rat'
	]),
	say('residence-3', 'aldric', 'Aldric often visits [[Oakhaven]].'),
	say('residence-4', 'aldric', 'Aldric comes from [[Oakhaven]].'),
	say('work-1', 'tobin', 'Tobin works at [[The Gilded Rat]].', [
		'Tobin Reeve',
		'works_at',
		'The Gilded Rat'
	]),
	say('work-2', 'mira', 'Mira works for [[The Tidewatch]].', [
		'The Tidewatch',
		'employs',
		'Mira Coll'
	]),
	say('work-3', 'mira', 'She trades with [[The Tidewatch]].'),
	say('birth-1', 'aldric', 'Aldric was born in [[Oakhaven]].', [A, 'born_in', 'Oakhaven']),
	say(
		'birth-2',
		'sennah',
		'Sennah died in [[Cairnmouth]] last winter.',
		['Mother Sennah', 'status', 'died'],
		['Mother Sennah', 'died_in', 'Cairnmouth']
	),
	say('rumour-1', 'aldric', 'Some say Aldric owns [[The Gilded Rat]].'),
	say('rumour-2', 'aldric', 'Aldric is rumoured to be a member of [[The Tidewatch]].'),
	say('rumour-3', 'mira', 'Tobin swears Mira lives in [[Oakhaven]].'),
	say('rumour-4', 'key', 'Perhaps [[Mother Sennah]] has it.'),
	say('negation-1', 'aldric', 'Aldric is not a member of [[The Tidewatch]].'),
	say('negation-2', 'key', '[[Mira Coll]] never owned it.'),
	say('negation-3', 'mira', 'Mira does not live in [[Cairnmouth]].'),
	say('negation-4', 'tobin', 'Tobin refused to work for [[The Tidewatch]].'),
	say('past-1', 'aldric', 'Aldric used to live in [[Cairnmouth]].'),
	say('past-2', 'mira', 'She left [[The Tidewatch]] years ago.'),
	say('past-3', 'key', 'It once belonged to [[Tobin Reeve]].'),
	say('past-4', 'mira', 'Mira joined [[The Tidewatch]] as a girl.', [
		'Mira Coll',
		'member_of',
		'The Tidewatch'
	]),
	say('plan-1', 'aldric', 'Aldric will move to [[Oakhaven]] in spring.'),
	say('plan-2', 'tobin', 'Tobin wants to join [[The Tidewatch]].'),
	say('plan-3', 'mira', 'Mira is sailing to [[Cairnmouth]].'),
	say('plan-4', 'rat', '[[Mira Coll]] means to buy The Gilded Rat.'),
	say('question-1', 'key', 'Does [[Mother Sennah]] keep it?'),
	say('question-2', 'aldric', 'Was Aldric born in [[Cairnmouth]]?'),
	say('hypothetical-1', 'aldric', 'If the ferry sinks, Aldric will stay in [[Oakhaven]].'),
	say('hypothetical-2', 'mira', 'Had she stayed, Mira would command [[The Tidewatch]].'),
	say('hypothetical-3', 'key', 'Whoever holds it could open the vault of [[The Tidewatch]].'),
	say(
		'clauses-1',
		'aldric',
		'Born in [[Oakhaven]], Aldric now lives in [[Cairnmouth]].',
		[A, 'born_in', 'Oakhaven'],
		[A, 'located_in', 'Cairnmouth']
	),
	say(
		'clauses-2',
		'mira',
		'Her husband Tobin died in [[Oakhaven]], and Mira lives in [[Cairnmouth]].',
		['Tobin Reeve', 'died_in', 'Oakhaven'],
		['Mira Coll', 'located_in', 'Cairnmouth']
	),
	say(
		'clauses-3',
		'aldric',
		'Aldric works at [[The Gilded Rat]] and sleeps at [[Salt Point Lighthouse]].',
		[A, 'works_at', 'The Gilded Rat'],
		[A, 'located_in', 'Salt Point Lighthouse']
	),
	say(
		'clauses-4',
		'mira',
		'Mira was born in [[Oakhaven]]; Tobin was born in [[Cairnmouth]].',
		['Mira Coll', 'born_in', 'Oakhaven'],
		['Tobin Reeve', 'born_in', 'Cairnmouth']
	),
	say(
		'clauses-5',
		'sennah',
		'Sennah lives in [[Cairnmouth]], while Aldric has moved to [[Oakhaven]].',
		['Mother Sennah', 'located_in', 'Cairnmouth'],
		[A, 'located_in', 'Oakhaven']
	),
	say('clauses-6', 'mira', 'Mira owns [[The Gilded Rat]], which she no longer runs herself.', [
		'Mira Coll',
		'owns',
		'The Gilded Rat'
	]),
	say(
		'clauses-7',
		'mira',
		'Mira keeps [[The Brass Key]], which belongs to [[Aldric Vane|Aldric]].',
		['Mira Coll', 'keeps', 'The Brass Key'],
		[A, 'owns', 'The Brass Key']
	),
	say('clauses-8', 'aldric', 'Aldric used to live in [[Oakhaven]], but Mira still lives there.'),
	say('clauses-9', 'tobin', 'Tobin, whose father died at sea, lives in [[Oakhaven]].', [
		'Tobin Reeve',
		'located_in',
		'Oakhaven'
	]),
	say(
		'clauses-10',
		'key',
		'The Brass Key is in [[Mother Sennah]]’s keeping, and [[Mira Coll]] wants it.',
		['Mother Sennah', 'keeps', 'The Brass Key']
	),
	say('role-1', 'mira', 'Captain of [[The Tidewatch]].', [
		'Mira Coll',
		'commands',
		'The Tidewatch'
	]),
	say('role-2', 'tobin', 'Works for [[Mother Sennah]].', [
		'Mother Sennah',
		'employs',
		'Tobin Reeve'
	]),
	say(
		'role-3',
		'aldric',
		'Born in [[The Sable Reach]], lives in [[Cairnmouth]] now.',
		[A, 'born_in', 'The Sable Reach'],
		[A, 'located_in', 'Cairnmouth']
	)
]);

const italian = world('it', [
	say('direction-1', 'faro', 'Sorge a sud di [[Cairnmouth]].'),
	say('direction-2', 'faro', 'Il faro è a due giorni di costa da [[Cairnmouth]].'),
	say('direction-3', 'altofonte', 'Altofonte si trova a nord della [[La Costa Nera|Costa Nera]].'),
	say(
		'direction-4',
		'ratto',
		'A est del [[Il Faro di Capo Sale|Faro di Capo Sale]] sorge il Ratto Dorato.'
	),
	say('direction-5', 'altofonte', 'La strada da Altofonte a [[Cairnmouth]] va verso ovest.'),
	say('near-1', 'ratto', 'Il Ratto Dorato è vicino a [[Cairnmouth]].'),
	say('near-2', 'faro', 'Sta un miglio fuori da [[Cairnmouth]].'),
	say('near-3', 'altofonte', 'Altofonte confina con [[La Costa Nera]].'),
	say('near-4', 'aldric', 'Aldric passa spesso davanti al [[Il Ratto Dorato|Ratto Dorato]].'),
	say('inside-1', 'ratto', 'Il Ratto Dorato è a [[Cairnmouth]].', [
		'Il Ratto Dorato',
		'part_of',
		'Cairnmouth'
	]),
	say('inside-2', 'altofonte', 'Altofonte è un villaggio della [[La Costa Nera|Costa Nera]].', [
		'Altofonte',
		'part_of',
		'La Costa Nera'
	]),
	say('custody-1', 'chiave', 'La tiene [[Madre Sennah]].', [
		'Madre Sennah',
		'keeps',
		"La Chiave d'Ottone"
	]),
	say('custody-2', 'faro', 'La custodisce [[Madre Sennah]].', [
		'Madre Sennah',
		'keeps',
		'Il Faro di Capo Sale'
	]),
	say(
		'custody-3',
		'chiave',
		'La chiave è in mano a [[Tobin Reeve]] finché il consiglio non si riunisce.',
		['Tobin Reeve', 'keeps', "La Chiave d'Ottone"]
	),
	say('custody-4', 'campana', '[[Mira Colli]] fa la guardia alla Campana Sommersa.', [
		'Mira Colli',
		'keeps',
		'La Campana Sommersa'
	]),
	say('custody-5', 'chiave', 'Appartiene ad [[Aldric Vane|Aldric]].', [
		A,
		'owns',
		"La Chiave d'Ottone"
	]),
	say('custody-6', 'mira', 'Mira è la proprietaria del [[Il Ratto Dorato|Ratto Dorato]].', [
		'Mira Colli',
		'owns',
		'Il Ratto Dorato'
	]),
	say('custody-7', 'sennah', 'Gestisce [[Il Ratto Dorato]] per conto del padrone.', [
		'Madre Sennah',
		'works_at',
		'Il Ratto Dorato'
	]),
	say('residence-1', 'aldric', 'Aldric vive a [[Cairnmouth]].', [A, 'located_in', 'Cairnmouth']),
	say('residence-2', 'aldric', 'In questi giorni dorme al [[Il Ratto Dorato|Ratto Dorato]].', [
		A,
		'located_in',
		'Il Ratto Dorato'
	]),
	say('residence-3', 'aldric', 'Aldric va spesso ad [[Altofonte]].'),
	say('residence-4', 'aldric', 'Aldric viene da [[Altofonte]].'),
	say('work-1', 'tobin', 'Tobin lavora al [[Il Ratto Dorato|Ratto Dorato]].', [
		'Tobin Reeve',
		'works_at',
		'Il Ratto Dorato'
	]),
	say('work-2', 'mira', 'Mira lavora per [[La Guardia di Marea]].', [
		'La Guardia di Marea',
		'employs',
		'Mira Colli'
	]),
	say('work-3', 'mira', 'Commercia con [[La Guardia di Marea]].'),
	say('birth-1', 'aldric', 'Aldric è nato ad [[Altofonte]].', [A, 'born_in', 'Altofonte']),
	say(
		'birth-2',
		'sennah',
		'Sennah è morta a [[Cairnmouth]] lo scorso inverno.',
		['Madre Sennah', 'status', 'morta'],
		['Madre Sennah', 'died_in', 'Cairnmouth']
	),
	say(
		'rumour-1',
		'aldric',
		'C’è chi dice che Aldric possieda il [[Il Ratto Dorato|Ratto Dorato]].'
	),
	say(
		'rumour-2',
		'aldric',
		'Si mormora che Aldric sia un membro della [[La Guardia di Marea|Guardia di Marea]].'
	),
	say('rumour-3', 'mira', 'Tobin giura che Mira viva ad [[Altofonte]].'),
	say('rumour-4', 'chiave', 'Forse ce l’ha [[Madre Sennah]].'),
	say(
		'negation-1',
		'aldric',
		'Aldric non fa parte della [[La Guardia di Marea|Guardia di Marea]].'
	),
	say('negation-2', 'chiave', '[[Mira Colli]] non l’ha mai posseduta.'),
	say('negation-3', 'mira', 'Mira non abita a [[Cairnmouth]].'),
	say('negation-4', 'tobin', 'Tobin si è rifiutato di lavorare per [[La Guardia di Marea]].'),
	say('past-1', 'aldric', 'Un tempo Aldric abitava a [[Cairnmouth]].'),
	say('past-2', 'mira', 'Ha lasciato [[La Guardia di Marea]] anni fa.'),
	say('past-3', 'chiave', 'Una volta apparteneva a [[Tobin Reeve]].'),
	say(
		'past-4',
		'mira',
		'Mira è entrata nella [[La Guardia di Marea|Guardia di Marea]] da ragazza.',
		['Mira Colli', 'member_of', 'La Guardia di Marea']
	),
	say('plan-1', 'aldric', 'In primavera Aldric si trasferirà ad [[Altofonte]].'),
	say('plan-2', 'tobin', 'Tobin vuole entrare nella [[La Guardia di Marea|Guardia di Marea]].'),
	say('plan-3', 'mira', 'Mira sta navigando verso [[Cairnmouth]].'),
	say('plan-4', 'ratto', '[[Mira Colli]] ha intenzione di comprare il Ratto Dorato.'),
	say('question-1', 'chiave', 'La tiene [[Madre Sennah]]?'),
	say('question-2', 'aldric', 'Aldric è nato a [[Cairnmouth]]?'),
	say('hypothetical-1', 'aldric', 'Se il traghetto affonda, Aldric resterà ad [[Altofonte]].'),
	say('hypothetical-2', 'mira', 'Se fosse rimasta, Mira comanderebbe [[La Guardia di Marea]].'),
	say(
		'hypothetical-3',
		'chiave',
		'Chi la stringe potrebbe aprire il caveau della [[La Guardia di Marea|Guardia di Marea]].'
	),
	say(
		'clauses-1',
		'aldric',
		'Nato ad [[Altofonte]], Aldric ora vive a [[Cairnmouth]].',
		[A, 'born_in', 'Altofonte'],
		[A, 'located_in', 'Cairnmouth']
	),
	say(
		'clauses-2',
		'mira',
		'Suo marito Tobin è morto ad [[Altofonte]] e Mira vive a [[Cairnmouth]].',
		['Tobin Reeve', 'died_in', 'Altofonte'],
		['Mira Colli', 'located_in', 'Cairnmouth']
	),
	say(
		'clauses-3',
		'aldric',
		'Aldric lavora al [[Il Ratto Dorato|Ratto Dorato]] e dorme al [[Il Faro di Capo Sale|Faro di Capo Sale]].',
		[A, 'works_at', 'Il Ratto Dorato'],
		[A, 'located_in', 'Il Faro di Capo Sale']
	),
	say(
		'clauses-4',
		'mira',
		'Mira nacque ad [[Altofonte]]; Tobin nacque a [[Cairnmouth]].',
		['Mira Colli', 'born_in', 'Altofonte'],
		['Tobin Reeve', 'born_in', 'Cairnmouth']
	),
	say(
		'clauses-5',
		'sennah',
		'Sennah vive a [[Cairnmouth]], mentre Aldric si è trasferito ad [[Altofonte]].',
		['Madre Sennah', 'located_in', 'Cairnmouth'],
		[A, 'located_in', 'Altofonte']
	),
	say('clauses-6', 'mira', 'Mira possiede [[Il Ratto Dorato]], che non gestisce più di persona.', [
		'Mira Colli',
		'owns',
		'Il Ratto Dorato'
	]),
	say(
		'clauses-7',
		'mira',
		"Mira custodisce [[La Chiave d'Ottone]], che appartiene ad [[Aldric Vane|Aldric]].",
		['Mira Colli', 'keeps', "La Chiave d'Ottone"],
		[A, 'owns', "La Chiave d'Ottone"]
	),
	say('clauses-8', 'aldric', 'Un tempo Aldric viveva ad [[Altofonte]], ma Mira ci vive ancora.'),
	say('clauses-9', 'tobin', 'Tobin, il cui padre morì in mare, vive ad [[Altofonte]].', [
		'Tobin Reeve',
		'located_in',
		'Altofonte'
	]),
	say(
		'clauses-10',
		'chiave',
		'La chiave è in custodia a [[Madre Sennah]] e [[Mira Colli]] la vuole.',
		['Madre Sennah', 'keeps', "La Chiave d'Ottone"]
	),
	say('role-1', 'mira', 'Capitana della [[La Guardia di Marea|Guardia di Marea]].', [
		'Mira Colli',
		'commands',
		'La Guardia di Marea'
	]),
	say('role-2', 'tobin', 'Lavora per [[Madre Sennah]].', [
		'Madre Sennah',
		'employs',
		'Tobin Reeve'
	]),
	say(
		'role-3',
		'aldric',
		'Nato nella [[La Costa Nera|Costa Nera]], ora vive a [[Cairnmouth]].',
		[A, 'born_in', 'La Costa Nera'],
		[A, 'located_in', 'Cairnmouth']
	)
]);

export const precisionWorlds: readonly ReadingWorld[] = [english, italian];
