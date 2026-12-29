import { describe, expect, it } from 'vitest';
import {
	findConstraintFlags,
	type ConstraintClaim,
	type ConstraintInput,
	type ConstraintPredicate
} from './index.js';

const PARENT: Record<string, string | null> = {
	place: null,
	tavern: 'place',
	character: null,
	faction: null
};
const kinds = {
	ancestry(key: string) {
		const chain = [key];
		for (let next = PARENT[key]; next; next = PARENT[next]) chain.push(next);
		return chain;
	}
};
const KIND: Record<string, string> = {
	aldric: 'character',
	bryn: 'character',
	valdoria: 'place',
	cairnmouth: 'place',
	reach: 'place',
	rat: 'tavern',
	watch: 'faction',
	council: 'faction',
	cyn: 'character'
};

const predicates: ConstraintPredicate[] = [
	{
		id: 'located_in',
		key: 'located_in',
		objectKind: 'entity',
		valueType: null,
		functional: true,
		temporal: true,
		allowedFrom: ['character', 'faction'],
		allowedTo: ['place']
	},
	{
		id: 'part_of',
		key: 'part_of',
		objectKind: 'entity',
		valueType: null,
		functional: true,
		temporal: true,
		allowedFrom: ['place', 'faction'],
		allowedTo: ['place', 'faction']
	},
	{
		id: 'employs',
		key: 'employs',
		objectKind: 'entity',
		valueType: null,
		functional: false,
		temporal: true,
		allowedFrom: ['character', 'faction'],
		allowedTo: ['character']
	},
	{
		id: 'commands',
		key: 'commands',
		objectKind: 'entity',
		valueType: null,
		functional: false,
		temporal: true,
		allowedFrom: ['character', 'faction'],
		allowedTo: ['character', 'faction']
	},
	{
		id: 'status',
		key: 'status',
		objectKind: 'literal',
		valueType: 'text',
		functional: true,
		temporal: true,
		allowedFrom: ['character', 'place', 'faction'],
		allowedTo: []
	},
	{
		id: 'title',
		key: 'title',
		objectKind: 'literal',
		valueType: 'text',
		functional: true,
		temporal: false,
		allowedFrom: ['character'],
		allowedTo: []
	}
];

let n = 0;
function entityClaim(
	predicateId: string,
	subjectId: string,
	objectId: string,
	validFrom: number | null = null,
	validTo: number | null = null,
	derived = false
): ConstraintClaim {
	return {
		id: `c${++n}`,
		predicateId,
		subjectId,
		objectId,
		literal: null,
		validFrom,
		validTo,
		derived
	};
}
function valueClaim(
	predicateId: string,
	subjectId: string,
	value: string | number | boolean,
	validFrom: number | null = null,
	validTo: number | null = null
): ConstraintClaim {
	return {
		id: `c${++n}`,
		predicateId,
		subjectId,
		objectId: null,
		literal: { value },
		validFrom,
		validTo,
		derived: false
	};
}
function run(claims: ConstraintClaim[], touched?: string[]) {
	const input: ConstraintInput = {
		predicates,
		claims,
		kindOf: (id) => KIND[id],
		kinds,
		...(touched ? { touched } : {})
	};
	return findConstraintFlags(input);
}

describe('functional values that overlap', () => {
	it('flags two values of a functional predicate that hold at the same session', () => {
		const a = valueClaim('title', 'aldric', 'Captain', 1, 5);
		const b = valueClaim('title', 'aldric', 'Warden', 5, 9);
		const { flags } = run([a, b]);
		expect(flags).toHaveLength(1);
		expect(flags[0]).toMatchObject({
			rule: 'functional_overlap',
			focusId: 'aldric',
			claimIds: [a.id, b.id],
			overlap: { validFrom: 5, validTo: 5 }
		});
	});

	it('lets one end where the next begins, because an interval is inclusive of its last session only', () => {
		const a = valueClaim('title', 'aldric', 'Captain', 1, 4);
		const b = valueClaim('title', 'aldric', 'Warden', 5, null);
		expect(run([a, b]).flags).toEqual([]);
	});

	it('counts an open end: a claim that never stops overlaps every later one', () => {
		const a = valueClaim('title', 'aldric', 'Captain');
		const b = valueClaim('title', 'aldric', 'Warden', 40, 41);
		expect(run([a, b]).flags).toHaveLength(1);
	});

	it('does not flag the same value said twice, however it is written', () => {
		const a = valueClaim('title', 'aldric', 'Captain');
		const b = valueClaim('title', 'aldric', ' captain ', 2, 3);
		expect(run([a, b]).flags).toEqual([]);
	});

	it('judges stated claims only: a derived second value is not a conflict, whatever it stands on', () => {
		// No claim here says the two parents are nested, so only the claim's source keeps it quiet.
		const stated = entityClaim('part_of', 'rat', 'valdoria');
		const derived = entityClaim('part_of', 'rat', 'cairnmouth', null, null, true);
		expect(run([stated, derived]).flags).toEqual([]);
		expect(run([stated, { ...derived, derived: false }]).flags).toHaveLength(1);
	});

	it('does not flag a chain of part_of: the derived claim is the same answer given at a longer distance', () => {
		const stated = entityClaim('part_of', 'rat', 'valdoria');
		const derived = entityClaim('part_of', 'rat', 'reach', null, null, true);
		const up = entityClaim('part_of', 'valdoria', 'reach');
		expect(run([stated, derived, up]).flags).toEqual([]);
	});

	it('flags two stated parents that are not part of each other', () => {
		const a = entityClaim('part_of', 'rat', 'valdoria');
		const b = entityClaim('part_of', 'rat', 'cairnmouth');
		expect(run([a, b]).flags.map((f) => f.rule)).toEqual(['functional_overlap']);
	});

	it('does not read a non-functional predicate as one-valued', () => {
		const a = entityClaim('employs', 'watch', 'aldric');
		const b = entityClaim('employs', 'watch', 'bryn');
		expect(run([a, b]).flags).toEqual([]);
	});
});

describe('one entry in two places', () => {
	it('flags located_in at two places over one session as two_places', () => {
		const a = entityClaim('located_in', 'aldric', 'valdoria', 3, 6);
		const b = entityClaim('located_in', 'aldric', 'cairnmouth', 6, 8);
		const { flags } = run([a, b]);
		expect(flags).toHaveLength(1);
		expect(flags[0]).toMatchObject({ rule: 'two_places', overlap: { validFrom: 6, validTo: 6 } });
	});

	it('is satisfied when one place is part of the other, stated or derived', () => {
		const a = entityClaim('located_in', 'aldric', 'rat', 3);
		const b = entityClaim('located_in', 'aldric', 'reach', 3);
		const stated = entityClaim('part_of', 'rat', 'valdoria');
		const up = entityClaim('part_of', 'valdoria', 'reach');
		const derived = entityClaim('part_of', 'rat', 'reach', null, null, true);
		expect(run([a, b, stated, up, derived]).flags).toEqual([]);
	});

	it('is not satisfied by containment that holds at another session', () => {
		const a = entityClaim('located_in', 'aldric', 'valdoria', 3, 4);
		const b = entityClaim('located_in', 'aldric', 'cairnmouth', 3, 4);
		const later = entityClaim('part_of', 'valdoria', 'cairnmouth', 9, null);
		expect(run([a, b, later]).flags.map((f) => f.rule)).toEqual(['two_places']);
	});
});

describe('an entry that acts after its end', () => {
	it('flags a claim that begins after a status that ends the entry', () => {
		const dead = valueClaim('status', 'aldric', 'Dead', 4);
		const acts = entityClaim('employs', 'watch', 'aldric', 6);
		const { flags } = run([dead, acts]);
		expect(flags).toHaveLength(1);
		expect(flags[0]).toMatchObject({
			rule: 'acts_after_end',
			focusId: 'aldric',
			claimIds: [dead.id, acts.id],
			ending: 'Dead'
		});
	});

	it('reads the Italian words and the entry as either end of the claim', () => {
		const dead = valueClaim('status', 'aldric', 'morto', 4);
		const hires = entityClaim('employs', 'aldric', 'bryn', 5);
		expect(run([dead, hires]).flags.map((f) => f.rule)).toEqual(['acts_after_end']);
	});

	it('does not flag the session of the end itself, a claim before it, or one with no session', () => {
		const dead = valueClaim('status', 'aldric', 'dead', 4);
		expect(
			run([
				dead,
				entityClaim('employs', 'watch', 'aldric', 4),
				entityClaim('employs', 'watch', 'aldric', 2),
				entityClaim('employs', 'watch', 'aldric')
			]).flags
		).toEqual([]);
	});

	it('does not read where an entry is as something it does: a body is still somewhere', () => {
		const dead = valueClaim('status', 'aldric', 'dead', 4);
		expect(run([dead, entityClaim('located_in', 'aldric', 'valdoria', 6)]).flags).toEqual([]);
	});

	it('stops at the end of an ending that stops', () => {
		const dead = valueClaim('status', 'aldric', 'dead', 4, 6);
		const acts = entityClaim('employs', 'watch', 'aldric', 9);
		expect(run([dead, acts]).flags).toEqual([]);
	});

	it('ignores a status that is not an ending, and an ending with no session', () => {
		const wounded = valueClaim('status', 'aldric', 'wounded', 4);
		const dead = valueClaim('status', 'bryn', 'dead');
		expect(
			run([
				wounded,
				dead,
				entityClaim('employs', 'watch', 'aldric', 8),
				entityClaim('employs', 'watch', 'bryn', 8)
			]).flags
		).toEqual([]);
	});
});

describe('a claim that does not fit its predicate', () => {
	it('flags a subject outside the domain and an object outside the range', () => {
		const bad = entityClaim('located_in', 'rat', 'aldric');
		const { flags } = run([bad]);
		expect(flags).toHaveLength(1);
		expect(flags[0]).toMatchObject({
			rule: 'domain_range',
			claimIds: [bad.id],
			violations: ['subjectNotInDomain', 'objectNotInRange']
		});
	});

	it('admits a descendant kind of a listed one', () => {
		expect(run([entityClaim('part_of', 'rat', 'valdoria')]).flags).toEqual([]);
	});

	it('flags a value of the wrong type', () => {
		const bad = valueClaim('title', 'aldric', 7);
		expect(run([bad]).flags[0]).toMatchObject({ violations: ['valueTypeMismatch'] });
	});
});

describe('judging only what a write touched', () => {
	it('judges the touched entries and the ones whose claims point at them, and says which', () => {
		const a = entityClaim('located_in', 'aldric', 'valdoria', 3);
		const b = entityClaim('located_in', 'aldric', 'cairnmouth', 3);
		const other = valueClaim('title', 'bryn', 'x');
		const other2 = valueClaim('title', 'bryn', 'y');
		const all = run([a, b, other, other2]);
		expect(all.flags.map((f) => f.focusId).sort()).toEqual(['aldric', 'bryn']);
		expect(all.judged).toBeNull();

		const touched = run([a, b, other, other2], ['aldric']);
		expect(touched.flags.map((f) => f.focusId)).toEqual(['aldric']);
		expect([...touched.judged!].sort()).toEqual(['aldric']);

		// A change to who is part of whom reaches the entry whose claims point at the place.
		const viaPlace = run([a, b, other, other2], ['valdoria']);
		expect(viaPlace.flags.map((f) => f.focusId)).toEqual(['aldric']);
		expect(viaPlace.judged!.has('aldric')).toBe(true);
	});

	it('gives the same flags, with the same keys, in any order of the claims', () => {
		const a = valueClaim('title', 'aldric', 'Captain');
		const b = valueClaim('title', 'aldric', 'Warden');
		const c = entityClaim('located_in', 'aldric', 'valdoria');
		const d = entityClaim('located_in', 'aldric', 'cairnmouth');
		expect(run([a, b, c, d]).flags).toEqual(run([d, c, b, a]).flags);
	});
});

describe('one status, said twice', () => {
	it('reads a trailing stop as no difference: "dead" and "Dead." are one value', () => {
		const a = valueClaim('status', 'aldric', 'wounded');
		const b = valueClaim('status', 'aldric', 'Wounded.');
		expect(run([a, b]).flags).toEqual([]);
		expect(
			run([valueClaim('title', 'aldric', 'Captain'), valueClaim('title', 'aldric', 'captain!')])
				.flags
		).toEqual([]);
	});

	it('reads dead and morto as one value: the same ending in two languages is no conflict', () => {
		const dead = valueClaim('status', 'aldric', 'dead', 4);
		const morto = valueClaim('status', 'aldric', 'Morto.', 4);
		expect(run([dead, morto]).flags).toEqual([]);
		// ... but a different ending is a different value, and so is a status that is not an ending
		expect(
			run([dead, valueClaim('status', 'aldric', 'distrutto', 4)]).flags.map((f) => f.rule)
		).toEqual(['functional_overlap']);
		expect(
			run([dead, valueClaim('status', 'aldric', 'alive', 4)]).flags.map((f) => f.rule)
		).toEqual(['functional_overlap']);
	});

	it('does not merge the words of an ordinary text predicate: only a status says an ending', () => {
		const a = valueClaim('title', 'aldric', 'dead');
		const b = valueClaim('title', 'aldric', 'morto');
		expect(run([a, b]).flags.map((f) => f.rule)).toEqual(['functional_overlap']);
	});

	it('still ends the entry on a status with a trailing stop, in either language', () => {
		const dead = valueClaim('status', 'aldric', 'Morto.', 4);
		expect(
			run([dead, entityClaim('employs', 'watch', 'aldric', 6)]).flags.map((f) => f.rule)
		).toEqual(['acts_after_end']);
	});
});

describe('two people at the head of one group (LOR-2172)', () => {
	it('flags two people who command one faction at once, about the faction', () => {
		const a = entityClaim('commands', 'aldric', 'watch');
		const b = entityClaim('commands', 'bryn', 'watch');
		expect(run([a, b]).flags).toMatchObject([
			{ rule: 'two_holders', focusId: 'watch', claimIds: [a.id, b.id] }
		]);
		// A write that touches the faction finds it; one that touches neither end does not judge it.
		expect(run([a, b], ['watch']).flags).toHaveLength(1);
		expect(run([a, b], ['valdoria']).flags).toEqual([]);
	});

	it('asks one question about the people, however many claims say it and however many they are', () => {
		const twice = [
			entityClaim('commands', 'aldric', 'watch'),
			entityClaim('commands', 'aldric', 'watch'),
			entityClaim('commands', 'bryn', 'watch'),
			entityClaim('commands', 'bryn', 'watch')
		];
		const [pair, ...others] = run(twice).flags;
		expect(others).toEqual([]);
		expect(pair!.claimIds).toHaveLength(2);
		// The key is the group and the people, whichever claims say them.
		expect(run([twice[1]!, twice[3]!]).flags[0]!.key).toBe(pair!.key);

		const three = run([...twice, entityClaim('commands', 'cyn', 'watch')]).flags;
		expect(three).toHaveLength(1);
		expect(three[0]!.claimIds).toHaveLength(3);
		expect(three[0]!.key).not.toBe(pair!.key);
	});

	it('stops counting a holder from their own ending: dead, or dismissed', () => {
		const aldric = entityClaim('commands', 'aldric', 'watch');
		const later = entityClaim('commands', 'bryn', 'watch', 5);
		for (const word of ['dead', 'Dismissed.', 'destituito']) {
			const status = valueClaim('status', 'aldric', word, 3);
			expect(run([aldric, later, status]).flags, word).toEqual([]);
			// Writing the status judges the group again.
			expect(run([aldric, later, status], ['aldric']).judged).toContain('watch');
		}
		// With no session it says they hold nothing now.
		expect(run([aldric, later, valueClaim('status', 'aldric', 'dead')]).flags).toEqual([]);
		// Before it, or once they are back, they did hold it beside the other.
		expect(
			run([
				aldric,
				entityClaim('commands', 'bryn', 'watch', 2),
				valueClaim('status', 'aldric', 'dead', 3)
			]).flags.map((f) => f.overlap)
		).toEqual([{ validFrom: 2, validTo: 2 }]);
		expect(
			run([aldric, later, valueClaim('status', 'aldric', 'retired', 3, 6)]).flags
		).toHaveLength(1);
		// A status that says neither changes nothing.
		expect(run([aldric, later, valueClaim('status', 'aldric', 'wounded', 3)]).flags).toHaveLength(
			1
		);
	});

	it('leaves alone a succession, one person said twice, and a chain of command', () => {
		expect(
			run([
				entityClaim('commands', 'aldric', 'watch', 1, 2),
				entityClaim('commands', 'bryn', 'watch', 3)
			]).flags
		).toEqual([]);
		expect(
			run([entityClaim('commands', 'aldric', 'watch'), entityClaim('commands', 'aldric', 'watch')])
				.flags
		).toEqual([]);
		// A faction over the watch, and two people a third one answers to.
		expect(
			run([
				entityClaim('commands', 'aldric', 'watch'),
				entityClaim('commands', 'council', 'watch'),
				entityClaim('commands', 'aldric', 'bryn'),
				entityClaim('commands', 'cyn', 'bryn')
			]).flags
		).toEqual([]);
	});
});
