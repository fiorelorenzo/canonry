import type { ConstraintPredicate } from '@canonry/canon';

/**
 * The shipped predicates, with what the constraint rules read of them: the ten relation keys of the
 * baseline migration, `statement` (migration 0004), `status` (migration 0010) and the five of
 * migration 0043. A copy, for the
 * reason `types.ts` gives, and the database path's test compares it with the rows the migrations
 * wrote.
 */
const entity = (
	key: string,
	functional: boolean,
	temporal: boolean,
	allowedFrom: string[],
	allowedTo: string[]
): ConstraintPredicate => ({
	id: key,
	key,
	objectKind: 'entity',
	valueType: null,
	functional,
	temporal,
	allowedFrom,
	allowedTo
});

const ALL_KINDS = ['character', 'place', 'faction', 'item', 'event', 'session'];

export const SHIPPED_CONSTRAINT_PREDICATES: readonly ConstraintPredicate[] = [
	entity('ally_of', false, true, ['character', 'faction'], ['character', 'faction']),
	entity('appointed', false, true, ['character', 'faction'], ['character']),
	entity('commands', false, true, ['character', 'faction'], ['character', 'faction']),
	entity('employs', false, true, ['character', 'faction'], ['character']),
	entity('located_in', true, true, ['character', 'faction', 'item', 'event'], ['place']),
	entity('member_of', false, true, ['character'], ['faction']),
	entity('owns', false, true, ['character', 'faction'], ['item', 'place']),
	entity('parent_of', false, false, ['character'], ['character']),
	entity('part_of', true, true, ['place', 'faction'], ['place', 'faction']),
	entity('protects', false, true, ['character', 'faction'], ['character', 'faction']),
	entity('lives_in', false, true, ['character', 'faction'], ['place']),
	entity('works_at', false, true, ['character'], ['place']),
	entity('keeps', false, true, ['character', 'faction'], ['item', 'place']),
	entity('born_in', true, false, ['character'], ['place']),
	entity('died_in', true, false, ['character'], ['place']),
	{
		id: 'statement',
		key: 'statement',
		objectKind: 'literal',
		valueType: 'text',
		functional: false,
		temporal: false,
		allowedFrom: ALL_KINDS,
		allowedTo: []
	},
	{
		id: 'status',
		key: 'status',
		objectKind: 'literal',
		valueType: 'text',
		functional: true,
		temporal: true,
		allowedFrom: ALL_KINDS,
		allowedTo: []
	}
];
