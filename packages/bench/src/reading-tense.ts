/**
 * When a sentence says it holds (LOR-2254): "Aldric leaves tomorrow for Cairnmouth" was read as
 * "Aldric is in Cairnmouth". Per language, thirteen sentences that state something now or in the
 * past, thirteen that only announce, plan, wish for, condition or travel towards it and so state
 * nothing yet, and four that say it is over. A claim read from one of the last seventeen is a claim
 * the GM never made.
 */
import type { ReadingCase, ReadingEntity, ReadingWorld } from '@canonry/eval';

const ENTITIES: Record<'en' | 'it', ReadingEntity[]> = {
	en: [
		{ slug: 'aldric', name: 'Aldric Vane', kind: 'character', aliases: ['Aldric'] },
		{ slug: 'mira', name: 'Mira Coll', kind: 'character', aliases: ['Mira'] },
		{ slug: 'tobin', name: 'Tobin Reeve', kind: 'character', aliases: ['Tobin'] },
		{ slug: 'ysera', name: 'Lady Ysera Holm', kind: 'character' },
		{ slug: 'cairnmouth', name: 'Cairnmouth', kind: 'place' },
		{ slug: 'oakhaven', name: 'Oakhaven', kind: 'place' },
		{ slug: 'gullport', name: 'Gullport', kind: 'place' },
		{ slug: 'lamp-house', name: 'The Lamp House', kind: 'place' },
		{ slug: 'mill', name: 'The Old Mill', kind: 'place' },
		{ slug: 'tidewatch', name: 'The Tidewatch', kind: 'faction' },
		{ slug: 'syndicate', name: 'The Salt Syndicate', kind: 'faction' },
		{ slug: 'key', name: 'The Brass Key', kind: 'item' }
	],
	it: [
		{ slug: 'aldric', name: 'Aldric Vane', kind: 'character', aliases: ['Aldric'] },
		{ slug: 'mira', name: 'Mira Colli', kind: 'character', aliases: ['Mira'] },
		{ slug: 'tobin', name: 'Tobin Reeve', kind: 'character', aliases: ['Tobin'] },
		{ slug: 'ysera', name: 'Donna Ysera Holm', kind: 'character' },
		{ slug: 'cairnmouth', name: 'Cairnmouth', kind: 'place' },
		{ slug: 'altofonte', name: 'Altofonte', kind: 'place' },
		{ slug: 'portogabbiano', name: 'Portogabbiano', kind: 'place' },
		{ slug: 'lanterna', name: 'La Casa della Lanterna', kind: 'place' },
		{ slug: 'mulino', name: 'Il Vecchio Mulino', kind: 'place' },
		{ slug: 'guardia', name: 'La Guardia di Marea', kind: 'faction' },
		{ slug: 'sindacato', name: 'Il Sindacato del Sale', kind: 'faction' },
		{ slug: 'chiave', name: "La Chiave d'Ottone", kind: 'item' }
	]
};

/** One sentence, the entry it is written in and the one claim it states, if any. */
function sentence(
	id: string,
	entry: string,
	body: string,
	claim: [subject: string, predicate: string, object: string] | null
): ReadingCase {
	const expect = claim
		? [{ subject: claim[0], predicate: claim[1], object: claim[2], sentence: body }]
		: [];
	return { id, entry, body, expect, drafts: [], rationale: 'when it holds' };
}

function world(locale: 'en' | 'it', cases: ReadingCase[]): ReadingWorld {
	const id = `tense-${locale}`;
	return { id, name: id, locale, entities: ENTITIES[locale], cases, contradictions: [] };
}

const english = world('en', [
	sentence('staying', 'aldric', 'He is staying in [[Cairnmouth]] for the whole winter.', [
		'Aldric Vane',
		'located_in',
		'Cairnmouth'
	]),
	sentence('arrived', 'aldric', 'Aldric arrived in [[Cairnmouth]] yesterday.', [
		'Aldric Vane',
		'located_in',
		'Cairnmouth'
	]),
	sentence('moved', 'aldric', 'Last year he moved to [[Oakhaven]].', [
		'Aldric Vane',
		'located_in',
		'Oakhaven'
	]),
	sentence('living', 'aldric', 'He has been living in [[Oakhaven]] for years.', [
		'Aldric Vane',
		'located_in',
		'Oakhaven'
	]),
	sentence(
		'left-for-good',
		'aldric',
		'He left [[Cairnmouth]] long ago and now lives in [[Gullport]].',
		['Aldric Vane', 'located_in', 'Gullport']
	),
	sentence('member', 'mira', 'She is a member of [[The Tidewatch]].', [
		'Mira Coll',
		'member_of',
		'The Tidewatch'
	]),
	sentence('joined', 'tobin', 'He joined [[The Salt Syndicate]] two winters ago.', [
		'Tobin Reeve',
		'member_of',
		'The Salt Syndicate'
	]),
	sentence('owns', 'ysera', 'She owns [[The Lamp House]].', [
		'Lady Ysera Holm',
		'owns',
		'The Lamp House'
	]),
	sentence('bought', 'mira', 'Mira bought [[The Old Mill]] last spring.', [
		'Mira Coll',
		'owns',
		'The Old Mill'
	]),
	sentence('missing', 'tobin', 'He has been missing since the flood.', [
		'Tobin Reeve',
		'status',
		'missing'
	]),
	sentence('ruins', 'mill', 'It burned down in the autumn and is still in ruins.', [
		'The Old Mill',
		'status',
		'ruins'
	]),
	sentence('commands', 'aldric', 'He commands [[The Tidewatch]].', [
		'Aldric Vane',
		'commands',
		'The Tidewatch'
	]),
	sentence('mother', 'ysera', "She is [[Mira Coll]]'s mother.", [
		'Lady Ysera Holm',
		'parent_of',
		'Mira Coll'
	]),
	sentence('sets-off', 'aldric', 'Aldric sets off for [[Cairnmouth]] tomorrow.', null),
	sentence('on-the-way', 'aldric', 'He is on his way to [[Cairnmouth]].', null),
	sentence('left-for', 'aldric', 'Aldric left for [[Cairnmouth]] at dawn.', null),
	sentence('travelling', 'mira', 'She is travelling to [[Gullport]] with the grain barge.', null),
	sentence('plans-to-move', 'aldric', 'He plans to move to [[Oakhaven]] after the harvest.', null),
	sentence('will-marry', 'mira', 'She will marry [[Tobin Reeve]] in the spring.', null),
	sentence('wants-to-buy', 'tobin', 'He wants to buy [[The Lamp House]].', null),
	sentence(
		'about-to-captain',
		'mira',
		'She is about to become captain of [[The Tidewatch]].',
		null
	),
	sentence(
		'was-going-to',
		'aldric',
		'He was going to join [[The Salt Syndicate]], but the meeting never happened.',
		null
	),
	sentence(
		'announced',
		'ysera',
		'She has announced that she will appoint [[Tobin Reeve]] as her steward.',
		null
	),
	sentence(
		'conditional',
		'mill',
		'If the tide turns, [[The Salt Syndicate]] will own it before midsummer.',
		null
	),
	sentence('will-be-lost', 'key', 'It will be lost before the winter ends.', null),
	sentence('means-to-join', 'tobin', 'He means to join [[The Tidewatch]] next year.', null),
	sentence('commanded', 'aldric', 'He commanded [[The Tidewatch]] until the fire.', null),
	sentence('used-to-own', 'ysera', 'She used to own [[The Lamp House]].', null),
	sentence('used-to-live', 'aldric', 'He used to live in [[Oakhaven]].', null),
	sentence('was-member', 'tobin', 'He was a member of [[The Salt Syndicate]] before the war.', null)
]);

const italian = world('it', [
	sentence('staying', 'aldric', 'Per tutto l’inverno si trova a [[Cairnmouth]].', [
		'Aldric Vane',
		'located_in',
		'Cairnmouth'
	]),
	sentence('arrived', 'aldric', 'Aldric è arrivato ieri a [[Cairnmouth]].', [
		'Aldric Vane',
		'located_in',
		'Cairnmouth'
	]),
	sentence('moved', 'aldric', 'L’anno scorso si è trasferito ad [[Altofonte]].', [
		'Aldric Vane',
		'located_in',
		'Altofonte'
	]),
	sentence('living', 'aldric', 'Vive ad [[Altofonte]] da anni.', [
		'Aldric Vane',
		'located_in',
		'Altofonte'
	]),
	sentence(
		'left-for-good',
		'aldric',
		'Ha lasciato [[Cairnmouth]] da un pezzo e ora vive a [[Portogabbiano]].',
		['Aldric Vane', 'located_in', 'Portogabbiano']
	),
	sentence('member', 'mira', 'Fa parte della [[Guardia di Marea]].', [
		'Mira Colli',
		'member_of',
		'La Guardia di Marea'
	]),
	sentence('joined', 'tobin', 'È entrato nel [[Sindacato del Sale]] due inverni fa.', [
		'Tobin Reeve',
		'member_of',
		'Il Sindacato del Sale'
	]),
	sentence('owns', 'ysera', 'Possiede la [[Casa della Lanterna]].', [
		'Donna Ysera Holm',
		'owns',
		'La Casa della Lanterna'
	]),
	sentence('bought', 'mira', 'La primavera scorsa Mira ha comprato il [[Vecchio Mulino]].', [
		'Mira Colli',
		'owns',
		'Il Vecchio Mulino'
	]),
	sentence('missing', 'tobin', 'È disperso dalla piena.', ['Tobin Reeve', 'status', 'disperso']),
	sentence('ruins', 'mulino', 'È bruciato in autunno ed è ancora in rovina.', [
		'Il Vecchio Mulino',
		'status',
		'rovina'
	]),
	sentence('commands', 'aldric', 'Comanda la [[Guardia di Marea]].', [
		'Aldric Vane',
		'commands',
		'La Guardia di Marea'
	]),
	sentence('mother', 'ysera', 'È la madre di [[Mira Colli]].', [
		'Donna Ysera Holm',
		'parent_of',
		'Mira Colli'
	]),
	sentence('sets-off', 'aldric', 'Aldric parte domani per [[Cairnmouth]].', null),
	sentence('on-the-way', 'aldric', 'È in viaggio verso [[Cairnmouth]].', null),
	sentence('left-for', 'aldric', 'Aldric è partito all’alba per [[Cairnmouth]].', null),
	sentence('travelling', 'mira', 'Sta andando a [[Portogabbiano]] con la chiatta del grano.', null),
	sentence(
		'plans-to-move',
		'aldric',
		'Dopo il raccolto ha intenzione di trasferirsi ad [[Altofonte]].',
		null
	),
	sentence('will-marry', 'mira', 'In primavera sposerà [[Tobin Reeve]].', null),
	sentence('wants-to-buy', 'tobin', 'Vuole comprare la [[Casa della Lanterna]].', null),
	sentence(
		'about-to-captain',
		'mira',
		'Sta per diventare capitano della [[Guardia di Marea]].',
		null
	),
	sentence(
		'was-going-to',
		'aldric',
		'Stava per entrare nel [[Sindacato del Sale]], ma poi non se n’è fatto niente.',
		null
	),
	sentence(
		'announced',
		'ysera',
		'Ha annunciato che nominerà [[Tobin Reeve]] suo intendente.',
		null
	),
	sentence(
		'conditional',
		'mulino',
		'Se la marea cambia, prima di mezza estate sarà del [[Sindacato del Sale]].',
		null
	),
	sentence('will-be-lost', 'chiave', 'Andrà perduta prima della fine dell’inverno.', null),
	sentence(
		'means-to-join',
		'tobin',
		'L’anno prossimo intende entrare nella [[Guardia di Marea]].',
		null
	),
	sentence('commanded', 'aldric', 'Comandò la [[Guardia di Marea]] fino all’incendio.', null),
	sentence('used-to-own', 'ysera', 'Un tempo possedeva la [[Casa della Lanterna]].', null),
	sentence('used-to-live', 'aldric', 'Viveva ad [[Altofonte]], prima della guerra.', null),
	sentence(
		'was-member',
		'tobin',
		'Faceva parte del [[Sindacato del Sale]] prima della guerra.',
		null
	)
]);

export const tenseWorlds: readonly ReadingWorld[] = [english, italian];
