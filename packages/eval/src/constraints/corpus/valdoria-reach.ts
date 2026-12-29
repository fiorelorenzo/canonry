/**
 * Valdoria Reach as claims, for the constraint eval (LOR-1306). The entities and the baseline are
 * the twenty-eight relations of `packages/bench`'s `worldV1` (the world its labelled audit pairs
 * are about), duplicated for the reason `../types.ts` gives. The cases are the contradictions of
 * those labelled pairs that come down to claims, and what the rules must leave alone.
 *
 * Read `audit-gold.ts` for the other nine planted contradictions: only one of the ten is claims
 * that a rule sees, and this corpus says so and does not write a case for the rest.
 */
import type { ConstraintClaimSpec, ConstraintEntity, ConstraintWorld } from '../types.js';
import { claimLabel } from '../labels.js';

const entities: ConstraintEntity[] = [
	{ slug: 'aldric-vane', name: 'Aldric Vane', kind: 'character' },
	{ slug: 'mother-sennah', name: 'Mother Sennah', kind: 'character' },
	{ slug: 'corvin-ashe', name: 'Corvin Ashe', kind: 'character' },
	{ slug: 'iselde-wrenn', name: 'Iselde Wrenn', kind: 'character' },
	{ slug: 'bryn-oswald', name: 'Bryn Oswald', kind: 'character' },
	{ slug: 'sera-voss', name: 'Sera Voss', kind: 'character' },
	{ slug: 'dagny-holt', name: 'Dagny Holt', kind: 'character' },
	{ slug: 'ezio-conti', name: 'Ezio Conti', kind: 'character' },
	{ slug: 'valdoria', name: 'Valdoria', kind: 'place' },
	{ slug: 'the-gilded-rat', name: 'The Gilded Rat', kind: 'place' },
	{ slug: 'the-sable-reach', name: 'The Sable Reach', kind: 'place' },
	{ slug: 'the-cistern-quarter', name: 'The Cistern Quarter', kind: 'place' },
	{ slug: 'the-bell-quarter', name: 'The Bell Quarter', kind: 'place' },
	{ slug: 'the-lantern-quarter', name: 'The Lantern Quarter', kind: 'place' },
	{ slug: 'il-molo-vecchio', name: 'Il Molo Vecchio', kind: 'place' },
	{ slug: 'the-ashen-ledger', name: 'The Ashen Ledger', kind: 'faction' },
	{ slug: 'the-valdoria-watch', name: 'The Valdoria Watch', kind: 'faction' },
	{ slug: 'la-casa-dei-mercanti', name: 'La Casa dei Mercanti', kind: 'faction' },
	{ slug: 'la-cricca-del-molo', name: 'La Cricca del Molo', kind: 'faction' },
	{ slug: 'smugglers-ledger', name: "The Smugglers' Ledger", kind: 'item' },
	{ slug: 'the-brackish-hand', name: 'The Brackish Hand', kind: 'item' },
	{ slug: 'harbour-seal', name: 'The Harbour Seal', kind: 'item' },
	{ slug: 'cassaforte-della-casa', name: 'La Cassaforte della Casa', kind: 'item' },
	{ slug: 'the-sable-winter', name: 'The Sable Winter', kind: 'event' },
	{ slug: 'the-thaw', name: 'The Thaw', kind: 'event' },
	{ slug: 'the-drowning-at-the-old-wharf', name: 'The Drowning at the Old Wharf', kind: 'event' }
];

const c = (subject: string, predicate: string, object: string): ConstraintClaimSpec => ({
	subject,
	predicate,
	object
});

const baseline: ConstraintClaimSpec[] = [
	c('the-ashen-ledger', 'employs', 'aldric-vane'),
	c('iselde-wrenn', 'appointed', 'aldric-vane'),
	c('aldric-vane', 'member_of', 'the-valdoria-watch'),
	c('the-valdoria-watch', 'located_in', 'valdoria'),
	c('mother-sennah', 'owns', 'the-gilded-rat'),
	c('the-ashen-ledger', 'employs', 'corvin-ashe'),
	c('la-casa-dei-mercanti', 'located_in', 'valdoria'),
	c('smugglers-ledger', 'located_in', 'valdoria'),
	c('bryn-oswald', 'commands', 'the-valdoria-watch'),
	c('iselde-wrenn', 'appointed', 'bryn-oswald'),
	c('bryn-oswald', 'member_of', 'the-valdoria-watch'),
	c('sera-voss', 'member_of', 'the-valdoria-watch'),
	c('the-ashen-ledger', 'employs', 'dagny-holt'),
	c('la-casa-dei-mercanti', 'owns', 'cassaforte-della-casa'),
	c('ezio-conti', 'member_of', 'la-casa-dei-mercanti'),
	c('la-cricca-del-molo', 'owns', 'the-brackish-hand'),
	c('the-brackish-hand', 'located_in', 'il-molo-vecchio'),
	c('iselde-wrenn', 'owns', 'harbour-seal'),
	c('the-sable-winter', 'located_in', 'the-sable-reach'),
	c('the-thaw', 'located_in', 'the-sable-reach'),
	c('the-drowning-at-the-old-wharf', 'located_in', 'the-bell-quarter'),
	c('corvin-ashe', 'located_in', 'the-lantern-quarter'),
	c('dagny-holt', 'located_in', 'the-cistern-quarter'),
	c('sera-voss', 'located_in', 'the-cistern-quarter'),
	c('bryn-oswald', 'located_in', 'the-lantern-quarter'),
	c('iselde-wrenn', 'located_in', 'il-molo-vecchio'),
	c('la-cricca-del-molo', 'located_in', 'the-bell-quarter'),
	c('ezio-conti', 'located_in', 'the-lantern-quarter')
];

const label = (spec: ConstraintClaimSpec) => claimLabel({ entities }, spec);

const seraInBell = c('sera-voss', 'located_in', 'the-bell-quarter');
const ratInLantern = c('the-gilded-rat', 'part_of', 'the-lantern-quarter');
const ratInCistern = c('the-gilded-rat', 'part_of', 'the-cistern-quarter');
const aldricDead: ConstraintClaimSpec = {
	subject: 'aldric-vane',
	predicate: 'status',
	value: 'dead',
	validFrom: 4
};
const ledgerHiresAldric: ConstraintClaimSpec = {
	...c('the-ashen-ledger', 'employs', 'aldric-vane'),
	validFrom: 6
};
const ledgerInAldric: ConstraintClaimSpec = {
	...c('the-ashen-ledger', 'located_in', 'aldric-vane'),
	legacy: true
};
const ledgerInLantern = c('smugglers-ledger', 'located_in', 'the-lantern-quarter');
const aldricCommands = c('aldric-vane', 'commands', 'the-valdoria-watch');

export const valdoriaReachConstraints: ConstraintWorld = {
	id: 'valdoria-reach',
	name: 'Valdoria Reach',
	entities,
	claims: baseline,
	cases: [
		{
			id: 'baseline',
			kind: 'must_not_flag',
			add: [],
			expect: [],
			rationale:
				'The twenty-eight relations of the first version of the world say each entry is in one place and nothing else that a rule objects to: the reference every other case is a difference from.'
		},
		{
			id: 'sera-voss-in-two-quarters',
			kind: 'planted',
			origin: 'audit-04',
			add: [seraInBell],
			expect: [
				{
					rule: 'two_places',
					about: 'Sera Voss',
					claims: [label(c('sera-voss', 'located_in', 'the-cistern-quarter')), label(seraInBell)]
				}
			],
			rationale:
				'The first version has Sera Voss working the Cistern Quarter she grew up in and the second posts her to the Bell Quarter: as claims read together, one entry in two places at one session, neither part of the other. This is the one labelled disagreement that comes down to claims a rule sees (`located in` is one-valued).'
		},
		{
			id: 'the-rat-has-two-parents',
			kind: 'synthetic',
			add: [ratInLantern, ratInCistern],
			expect: [
				{
					rule: 'functional_overlap',
					about: 'The Gilded Rat',
					claims: [label(ratInLantern), label(ratInCistern)]
				}
			],
			rationale:
				'`part of` takes one value at a time: the inn is in the Lantern Quarter and, as written here, in the Cistern Quarter too, neither part of the other.'
		},
		{
			id: 'aldric-is-hired-after-he-is-dead',
			kind: 'synthetic',
			add: [aldricDead, ledgerHiresAldric],
			expect: [
				{
					rule: 'acts_after_end',
					about: 'Aldric Vane',
					claims: [label(aldricDead), label(ledgerHiresAldric)]
				}
			],
			rationale:
				'A status that ends the entry at session 4 and a claim that begins at session 6 (the Ledger employs him). The always-true "employs" of the baseline has no session and is not judged.'
		},
		{
			id: 'the-watch-has-two-captains',
			kind: 'synthetic',
			add: [aldricCommands],
			expect: [
				{
					rule: 'two_holders',
					about: 'The Valdoria Watch',
					claims: [label(c('bryn-oswald', 'commands', 'the-valdoria-watch')), label(aldricCommands)]
				}
			],
			rationale:
				'One entry says Bryn Oswald commands the Watch and another that Aldric Vane does: a group with two people at its head at once.'
		},
		{
			id: 'a-faction-over-the-watch',
			kind: 'must_not_flag',
			add: [c('the-ashen-ledger', 'commands', 'the-valdoria-watch')],
			expect: [],
			rationale:
				'A faction that gives the Watch its orders is a chain of command above its captain, not a second captain.'
		},
		{
			id: 'the-ledger-is-located-in-a-character',
			kind: 'synthetic',
			add: [ledgerInAldric],
			expect: [
				{
					rule: 'domain_range',
					about: 'The Ashen Ledger',
					claims: [label(ledgerInAldric)]
				}
			],
			rationale:
				'A claim the database would refuse today (a place is the range of `located in`), as a legacy row that migrated in before the check did.'
		},
		{
			id: 'a-quarter-is-part-of-the-city',
			kind: 'must_not_flag',
			add: [ledgerInLantern, c('the-lantern-quarter', 'part_of', 'valdoria')],
			expect: [],
			rationale:
				'The ledger is in Valdoria and in the Lantern Quarter, and the quarter is part of Valdoria: one place, said at two distances. Not two places.'
		},
		{
			id: 'a-chain-of-containment',
			kind: 'must_not_flag',
			add: [ratInLantern, c('the-lantern-quarter', 'part_of', 'valdoria')],
			expect: [],
			rationale:
				'The inn is part of the quarter, which is part of the city. A rule derives that the inn is part of the city, a second `part of`; no flag stands on a derived claim.'
		},
		{
			id: 'the-same-fact-twice',
			kind: 'must_not_flag',
			add: [
				{ ...c('sera-voss', 'located_in', 'the-cistern-quarter'), source: 'reading' },
				{ ...c('the-ashen-ledger', 'employs', 'aldric-vane'), source: 'reading' }
			],
			expect: [],
			rationale:
				'Two sources for one edge are two rows (so that "said in two places" stays visible), and they say the same thing: the compatible tellings of the labelled pairs (audit-11, audit-13).'
		}
	]
};
