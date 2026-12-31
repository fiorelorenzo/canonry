/**
 * #189/#191's own tests - the value of these issues is entirely in the judgement calls
 * (see relation-types.ts's own comments for the reasoning behind each), so these assert
 * on the calls themselves: the epic's four `employs` synonyms converge, an inverse label
 * never mints a second type, a genuinely new relation is recognised as one (against a real
 * embedder, not only a stub), a pair a type does not admit becomes `widen-proposed`, and a
 * gap on a *shipped* type forks a universe-scoped type instead of trying to mutate one that
 * cannot be mutated.
 *
 * #197's own tests are the `describe('cross-locale matching ...)` block below: nothing in
 * `ResolveRelationTypeInput` carries a locale, on purpose - the resolver matches a
 * proposed label against every shipped locale's strings unconditionally, so these tests
 * prove that without ever touching an "active interface language" concept at all.
 *
 * Against the real database (`openTestDb`), like every other integration test in this
 * package - `relationTypesForUniverse` is a real drizzle query, not something worth mocking.
 */
import { closeDb, createEntityKind } from '@canonry/db';
import { hashingEmbedder } from '@canonry/indexing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	resolveRelationType,
	type Embedder,
	type ResolveRelationTypeInput
} from './relation-types.js';
import { insertHomebrewUniverse, insertRelationType } from './test-helpers.js';
import { openTestDb } from './test-db.js';
import { normalizeRelationLabel, RELATION_TYPE_CATALOGUE } from '@canonry/lang';

// An embedder that must never be called - for a case rung 1 (exact/inverse match) is
// expected to resolve on its own, so this also proves rung 1 short-circuits rung 2 rather
// than merely happening to win.
const UNREACHABLE_EMBEDDER: Embedder = async () => {
	throw new Error('rung 2 (semantic match) should never run once rung 1 already resolved');
};

/** A hand-built stub standing in for a real semantic embedding model, for the three
 * `employs` synonyms no amount of normalisation can catch ("employer of" / "works for" /
 * "hires" share no letters with "employs" - see relation-types.ts's own rung-1 doc comment
 * for why that is rung 2's job, not rung 1's). One-hot per relation concept: the three
 * synonyms and "employs" itself all land on the same basis vector (cosine similarity
 * exactly 1), every other catalogue label lands on its own orthogonal one (similarity
 * exactly 0 to anything outside its own family) - a deliberately idealised stand-in for
 * `hashingEmbedder` produces (see the `SEMANTIC_REUSE_THRESHOLD` comment on why that
 * distinction matters, and the "fears" test below for the one case that does run against
 * the real network-free embedder instead of this stub).
 *
 * Both stubs recognise a text through `normalizeRelationLabel`, because that is the string
 * `bestSemanticMatch` hands an embedder since #690: "hires" arrives as "hire" and "located in"
 * as "locat in". Matching on the raw literal would make these stubs answer a question
 * production no longer asks.
 */
const EMPLOYS_FAMILY = ['employs', 'employer of', 'works for', 'hires'];
const CONCEPTS = [
	'employs',
	'commands',
	'located in',
	'member of',
	'ally of',
	'parent of',
	'owns',
	'appointed',
	'part of',
	'protects'
];
const conceptEmbedder: Embedder = async (texts) => {
	return texts.map((text) => {
		const key = normalizeRelationLabel(text);
		const index = EMPLOYS_FAMILY.some((label) => normalizeRelationLabel(label) === key)
			? CONCEPTS.indexOf('employs')
			: CONCEPTS.findIndex((concept) => normalizeRelationLabel(concept) === key);
		const vector = new Array(CONCEPTS.length).fill(0);
		if (index >= 0) vector[index] = 1;
		return vector;
	});
};

/** "si trova a" is a genuine Italian paraphrase of "located in" - not an exact string
 * match against the catalogue's own Italian label ("si trova in") in any locale, so
 * resolving it has to be rung 2's job. Every other text this maps against every locale's
 * label/inverse label for every shipped key, one-hot per key - the same idealised-judgement
 * idiom `conceptEmbedder` above uses, just built from `RELATION_TYPE_CATALOGUE` directly so
 * this stays a stand-in for "the embedder recognises this text as this shipped concept",
 * not a hardcoded duplicate of the catalogue's strings. */
const LOCATED_IN_PARAPHRASE = 'si trova a';
const CATALOGUE_KEYS = Object.keys(RELATION_TYPE_CATALOGUE.en);
function crossLocaleConceptFor(text: string): string | null {
	const normalized = normalizeRelationLabel(text);
	if (normalized === normalizeRelationLabel(LOCATED_IN_PARAPHRASE)) return 'located_in';
	for (const key of CATALOGUE_KEYS) {
		const en = RELATION_TYPE_CATALOGUE.en[key]!;
		const it = RELATION_TYPE_CATALOGUE.it[key]!;
		const strings = [en.label, en.inverseLabel, it.label, it.inverseLabel];
		if (strings.some((s) => normalizeRelationLabel(s) === normalized)) return key;
	}
	return null;
}
const crossLocaleEmbedder: Embedder = async (texts) =>
	texts.map((text) => {
		const concept = crossLocaleConceptFor(text);
		const vector = new Array(CATALOGUE_KEYS.length).fill(0);
		if (concept) vector[CATALOGUE_KEYS.indexOf(concept)] = 1;
		return vector;
	});

describe('resolveRelationType', () => {
	const db = openTestDb();

	afterAll(async () => {
		await closeDb(db);
	});

	function baseInput(
		universeId: string,
		overrides: Partial<ResolveRelationTypeInput> = {}
	): ResolveRelationTypeInput {
		return {
			universeId,
			label: 'employs',
			inverseLabel: 'employed by',
			cardinality: 'one_to_many',
			fromType: 'faction',
			toType: 'character',
			...overrides
		};
	}

	it('the epic\'s four synonyms of "employs" all resolve to the same shipped type', async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);
		const deps = { db, embed: conceptEmbedder };

		const exact = await resolveRelationType(deps, baseInput(universeId, { label: 'employs' }));
		expect(exact.kind).toBe('existing');
		if (exact.kind !== 'existing') throw new Error('unreachable');
		expect(exact.type.universeId).toBeNull(); // the shipped catalogue row, not a fork

		const shippedId = exact.type.id;

		for (const label of ['employer of', 'works for', 'hires']) {
			const resolution = await resolveRelationType(deps, baseInput(universeId, { label }));
			expect(resolution.kind).toBe('reuse-proposed');
			if (resolution.kind !== 'reuse-proposed') throw new Error('unreachable');
			expect(resolution.type.id).toBe(shippedId);
			expect(resolution.proposedLabel).toBe(label);
		}
	});

	it("a label matching an existing type's inverse label reuses it, ends reversed, rather than creating a second type", async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);

		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			baseInput(universeId, {
				label: 'Commanded By', // catalogue "commands"'s own inverse label, cased/spaced differently
				inverseLabel: 'commands',
				fromType: 'character',
				toType: 'faction'
			})
		);

		expect(resolution.kind).toBe('existing');
		if (resolution.kind !== 'existing') throw new Error('unreachable');
		expect(resolution.type.label).toBe('commands');
		expect(resolution.type.universeId).toBeNull();
		// Issue #628: the caller has to swap the ends to write a correct row, and the
		// resolution is what tells it so. This used to be re-derived by the caller with an
		// exported `isInverseMatch`, which no caller ever called.
		expect(resolution.reversed).toBe(true);
	});

	it("a universe's own override of a shipped label wins on an exact tie", async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);
		const own = await insertRelationType(db, universeId, {
			label: 'employs',
			inverseLabel: 'employed by',
			cardinality: 'many_to_many',
			allowedFrom: ['character', 'faction', 'item', 'event', 'place', 'session'],
			allowedTo: ['character', 'faction', 'item', 'event', 'place', 'session']
		});

		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			baseInput(universeId, { label: 'employs' })
		);

		expect(resolution.kind).toBe('existing');
		if (resolution.kind !== 'existing') throw new Error('unreachable');
		expect(resolution.type.id).toBe(own.id);
		expect(resolution.type.universeId).toBe(universeId);
	});

	it('a genuinely new relation ("fears") comes back new-proposed, against a real embedder', async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);

		const resolution = await resolveRelationType(
			{ db, embed: hashingEmbedder },
			baseInput(universeId, {
				label: 'fears',
				inverseLabel: 'feared by',
				fromType: 'character',
				toType: 'character'
			})
		);

		expect(resolution.kind).toBe('new-proposed');
		if (resolution.kind !== 'new-proposed') throw new Error('unreachable');
		expect(resolution.label).toBe('fears');
		expect(resolution.inverseLabel).toBe('feared by');
		expect(resolution.from).toBe('character');
		expect(resolution.to).toBe('character');
	});

	it('gives two labels rung 1 calls one string the same rung-2 answer (issue #690)', async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);
		// A stub that scores the two spellings differently, which is what the real model does:
		// #629 measured `situata in` and `situato in` at 0.8414 and 0.8221 against `located in`,
		// and any threshold between them resolves one and asks about the other. Rung 1 and
		// `packages/db`'s dedupe key had already declared them one question, so that gap was a
		// rung contradicting the rung above it. Both labels reach the embedder as the same string
		// now, so no stub can tell them apart: the first branch below is unreachable through
		// `bestSemanticMatch` and is what fails this case on 1d656be.
		const masculineOnly: Embedder = async (texts) =>
			texts.map((text) => {
				if (text === 'situata in') return [0, 1];
				const key = normalizeRelationLabel(text);
				return key === normalizeRelationLabel('situato in') ||
					key === normalizeRelationLabel(RELATION_TYPE_CATALOGUE.en.located_in!.label)
					? [1, 0]
					: [0, 1];
			});

		const resolutions = [];
		for (const label of ['situata in', 'situato in']) {
			resolutions.push(
				await resolveRelationType(
					{ db, embed: masculineOnly },
					baseInput(universeId, {
						label,
						inverseLabel: 'contiene',
						fromType: 'character',
						toType: 'place'
					})
				)
			);
		}

		const [feminine, masculine] = resolutions;
		expect(feminine?.kind).toBe('reuse-proposed');
		expect(masculine?.kind).toBe(feminine?.kind);
		if (feminine?.kind !== 'reuse-proposed' || masculine?.kind !== 'reuse-proposed') {
			throw new Error('unreachable');
		}
		expect(masculine.type.id).toBe(feminine.type.id);
		expect(feminine.type.key).toBe('located_in');
		// Guardrail 1 and guardrail 3 both: the label the GM reads and the evidence quote it are
		// still the words the model wrote, not the string the rung compared.
		expect(feminine.proposedLabel).toBe('situata in');
	});

	it("asks to widen the world's copy of a shipped type, however the file words it", async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);
		const own = await insertRelationType(db, universeId, {
			label: 'commands',
			inverseLabel: 'commanded by',
			cardinality: 'many_to_many',
			allowedFrom: ['character'],
			allowedTo: ['item']
		});

		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			baseInput(universeId, {
				label: 'comanda',
				inverseLabel: 'comandato da',
				fromType: 'item',
				toType: 'item'
			})
		);

		expect(resolution).toMatchObject({
			kind: 'widen-proposed',
			type: { id: own.id },
			addFrom: 'item'
		});
	});

	it("a pair a universe's own type does not admit comes back widen-proposed, not a rejection or a silent write", async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);
		const own = await insertRelationType(db, universeId, {
			label: 'guards',
			inverseLabel: 'guarded by',
			cardinality: 'many_to_many',
			allowedFrom: ['character'],
			allowedTo: ['place']
		});

		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			baseInput(universeId, {
				label: 'guards',
				inverseLabel: 'guarded by',
				fromType: 'character',
				toType: 'item' // "place" is admitted, "item" is not
			})
		);

		expect(resolution.kind).toBe('widen-proposed');
		if (resolution.kind !== 'widen-proposed') throw new Error('unreachable');
		expect(resolution.type.id).toBe(own.id);
		expect(resolution.addFrom).toBeUndefined(); // "character" was already admitted
		expect(resolution.addTo).toBe('item');
	});

	it('a pair the shipped catalogue does not admit forks a universe-scoped type instead of widen-proposed (the shipped row is migration-only)', async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);

		// Shipped "owns": {character,faction} -> {item,place}. "event" is not admitted on
		// either side.
		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			baseInput(universeId, {
				label: 'owns',
				inverseLabel: 'owned by',
				fromType: 'character',
				toType: 'event'
			})
		);

		expect(resolution.kind).toBe('new-proposed');
		if (resolution.kind !== 'new-proposed') throw new Error('unreachable');
		// Forks under the catalogue's own canonical label/inverseLabel/cardinality, not a
		// fresh guess - "the same 'owns', just wider for this universe".
		expect(resolution.label).toBe('owns');
		expect(resolution.inverseLabel).toBe('owned by');
		expect(resolution.cardinality).toBe('one_to_many');
		expect(resolution.from).toBe('character');
		expect(resolution.to).toBe('event');
	});
});

describe('cross-locale matching (#197)', () => {
	const db = openTestDb();

	afterAll(async () => {
		await closeDb(db);
	});

	function baseInput(
		universeId: string,
		overrides: Partial<ResolveRelationTypeInput> = {}
	): ResolveRelationTypeInput {
		return {
			universeId,
			label: 'comanda',
			inverseLabel: 'comandato da',
			cardinality: 'one_to_many',
			fromType: 'character',
			toType: 'faction',
			...overrides
		};
	}

	it('rung 1 resolves an Italian label onto a shipped type, even though nothing about the caller says which locale it is', async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);

		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			baseInput(universeId, { label: 'comanda' }) // "commands" in Italian
		);

		expect(resolution.kind).toBe('existing');
		if (resolution.kind !== 'existing') throw new Error('unreachable');
		expect(resolution.type.key).toBe('commands');
		expect(resolution.type.universeId).toBeNull(); // the shipped row, not a fresh fork
	});

	it('rung 1b resolves an Italian *inverse* label onto a shipped type with the ends reversed', async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);

		// "ha come membro" is "member of"'s own Italian inverse label ("has member") -
		// proposed faction -> character, the ends `member of` itself would use, since a
		// match on the inverse swaps which of the caller's entities plays which side.
		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			baseInput(universeId, {
				label: 'Ha Come Membro',
				inverseLabel: 'membro di',
				fromType: 'faction',
				toType: 'character'
			})
		);

		expect(resolution.kind).toBe('existing');
		if (resolution.kind !== 'existing') throw new Error('unreachable');
		expect(resolution.type.key).toBe('member_of');
		expect(resolution.type.universeId).toBeNull();
	});

	it('rung 2 resolves an Italian paraphrase (not an exact catalogue string in any locale) onto a shipped type semantically', async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);

		const resolution = await resolveRelationType(
			{ db, embed: crossLocaleEmbedder },
			baseInput(universeId, {
				label: LOCATED_IN_PARAPHRASE,
				inverseLabel: 'contiene',
				fromType: 'faction',
				toType: 'place'
			})
		);

		expect(resolution.kind).toBe('reuse-proposed');
		if (resolution.kind !== 'reuse-proposed') throw new Error('unreachable');
		expect(resolution.type.key).toBe('located_in');
		expect(resolution.type.universeId).toBeNull();
		expect(resolution.proposedLabel).toBe(LOCATED_IN_PARAPHRASE);
	});

	it("a universe's own type still only matches its own authored label, never through the shipped catalogue's other locales", async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);
		await insertRelationType(db, universeId, {
			label: 'comanda', // deliberately the shipped catalogue's own Italian word, as a
			// universe's own English-interface label - this type has no catalogue entry
			// (`universeId` is not null), so cross-locale expansion must not apply to it.
			inverseLabel: 'comandato da su misura'
		});

		// "commands"'s own real Italian catalogue label is "comanda" too, but the shipped
		// row is a *different* type - an exact match still has to resolve to whichever row
		// actually reads "comanda" today (universe-owned overrides shipped, same rule the
		// existing English test above already covers), never both at once.
		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			baseInput(universeId, { label: 'comanda' })
		);

		expect(resolution.kind).toBe('existing');
		if (resolution.kind !== 'existing') throw new Error('unreachable');
		expect(resolution.type.universeId).toBe(universeId); // the universe's own row won the tie
	});
});
describe('a label that says the opposite of a type (LOR-69)', () => {
	let db: ReturnType<typeof openTestDb>;
	beforeAll(() => {
		db = openTestDb();
	});
	afterAll(async () => {
		await closeDb(db);
	});

	it('never merges hostility onto friendship or protection, however close the vectors are', async () => {
		const { id: universeId } = await insertHomebrewUniverse(db);
		await insertRelationType(db, universeId, { label: 'ally of', inverseLabel: 'ally of' });
		// The worst a model can do: "combatte contro" reads exactly like the friendly labels.
		const friendly = ['ally of', 'alleato di', 'protects', 'protegge', 'combatte contro'].map(
			normalizeRelationLabel
		);
		const embed: Embedder = async (texts) =>
			texts.map((text) => (friendly.includes(text) ? [1, 0] : [0, 1]));

		const resolution = await resolveRelationType(
			{ db, embed },
			{
				universeId,
				label: 'combatte contro',
				inverseLabel: 'combattuto da',
				cardinality: 'many_to_many',
				fromType: 'character',
				toType: 'character'
			}
		);

		expect(resolution).toMatchObject({ kind: 'new-proposed', label: 'combatte contro' });
	});
});

describe('a place inside a place, and a label of function words (LOR-2188)', () => {
	const db = openTestDb();

	afterAll(async () => {
		await closeDb(db);
	});

	const tie = (
		universeId: string,
		label: string,
		fromType: string,
		toType: string
	): ResolveRelationTypeInput => ({
		universeId,
		label,
		inverseLabel: 'x',
		cardinality: 'many_to_one',
		fromType,
		toType
	});
	const resolve = async (universeId: string, label: string, from: string, to: string) => {
		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			tie(universeId, label, from, to)
		);
		return {
			kind: resolution.kind,
			key: 'type' in resolution ? resolution.type.key : null,
			reversed: resolution.reversed
		};
	};
	const existing = (key: string, reversed = false) => ({ kind: 'existing', key, reversed });

	it('reads `located in` between two places as `part of`, either way round', async () => {
		const { id } = await insertHomebrewUniverse(db);
		for (const label of ['located in', 'is located in', 'si trova in', 'al']) {
			expect(await resolve(id, label, 'place', 'place'), label).toEqual(existing('part_of'));
		}
		for (const label of ['contains', 'contiene']) {
			expect(await resolve(id, label, 'place', 'place'), label).toEqual(existing('part_of', true));
		}
	});

	it('counts a custom kind under place as a place', async () => {
		const { id } = await insertHomebrewUniverse(db);
		const tavern = await createEntityKind(db, id, { label: 'Tavern', parentKey: 'place' });
		expect(await resolve(id, 'si trova in', tavern.key, 'place')).toEqual(existing('part_of'));
		expect(await resolve(id, 'nella', 'character', tavern.key)).toEqual(existing('located_in'));
	});

	it('leaves anything else in a place `located in` it', async () => {
		const { id } = await insertHomebrewUniverse(db);
		for (const label of ['si trova in', 'al', 'at the']) {
			expect(await resolve(id, label, 'character', 'place'), label).toEqual(existing('located_in'));
		}
	});

	it("keeps a world's own wider `located in`", async () => {
		const { id } = await insertHomebrewUniverse(db);
		const own = await insertRelationType(db, id, {
			label: 'located in',
			inverseLabel: 'contains',
			allowedFrom: ['character', 'place'],
			allowedTo: ['place']
		});
		for (const label of ['located in', 'si trova in', 'al']) {
			const resolution = await resolveRelationType(
				{ db, embed: UNREACHABLE_EMBEDDER },
				tie(id, label, 'place', 'place')
			);
			expect(resolution, label).toMatchObject({ kind: 'existing', type: { id: own.id } });
		}
	});

	it('reads a location said with the verb to be', async () => {
		const { id } = await insertHomebrewUniverse(db);
		for (const label of ['is in', 'è al', 'sono in', 'is within']) {
			expect(await resolve(id, label, 'character', 'place'), label).toEqual(existing('located_in'));
		}
	});

	it("takes the shipped `located in` where the world's own does not admit the pair", async () => {
		const { id } = await insertHomebrewUniverse(db);
		await insertRelationType(db, id, {
			label: 'located in',
			inverseLabel: 'contains',
			allowedFrom: ['place'],
			allowedTo: ['place']
		});
		for (const label of ['al', 'nella', 'at']) {
			const resolution = await resolveRelationType(
				{ db, embed: UNREACHABLE_EMBEDDER },
				tie(id, label, 'character', 'place')
			);
			expect(resolution, label).toMatchObject({ kind: 'existing', type: { universeId: null } });
		}
	});

	it('takes for "contains" the tie that admits the pair, not the first row', async () => {
		const { id } = await insertHomebrewUniverse(db);
		await insertRelationType(db, id, {
			label: 'part of',
			inverseLabel: 'holds',
			allowedFrom: ['place'],
			allowedTo: ['place']
		});
		const locatedIn = await insertRelationType(db, id, {
			label: 'located in',
			inverseLabel: 'holds',
			allowedFrom: ['character'],
			allowedTo: ['place']
		});
		const resolution = await resolveRelationType(
			{ db, embed: UNREACHABLE_EMBEDDER },
			tie(id, 'holds', 'place', 'character')
		);
		expect(resolution).toMatchObject({
			kind: 'existing',
			type: { id: locatedIn.id },
			reversed: true
		});
	});

	it('never proposes a type for function words that say no tie', async () => {
		const { id } = await insertHomebrewUniverse(db);
		for (const [label, from, to] of [
			['sotto il', 'place', 'place'],
			['under the', 'item', 'place'],
			['da', 'character', 'place'],
			['from', 'character', 'place'],
			['al', 'character', 'character']
		] as const) {
			expect(await resolve(id, label, from, to), label).toEqual({
				kind: 'unworded',
				key: null,
				reversed: false
			});
		}
	});
});

// `normalizeRelationLabel`'s own cases moved to `packages/lang/src/relation-catalogue.test.ts`
// with the function itself (#669). What stays here is the rung that uses it, above.
