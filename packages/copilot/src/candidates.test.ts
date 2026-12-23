import { describe, expect, it } from 'vitest';
import {
	buildCandidatePool,
	namesEntityIn,
	type CandidateEvidence,
	type CandidateGraph
} from './candidates.js';
import { semanticDiff } from './diff.js';

// A trimmed slice of packages/eval's valdoria-reach world, just enough to exercise every
// evidence source without dragging the whole corpus into a unit test.
const GRAPH: CandidateGraph = {
	entities: [
		{
			id: 'aldric-vane',
			type: 'character',
			name: 'Aldric Vane',
			aliases: ['Captain Vane'],
			body: 'Dismissed from the watch, he now answers to [[The Ashen Ledger]]. He still drinks at [[The Gilded Rat]].',
			language: null
		},
		{
			id: 'iselde-wrenn',
			type: 'character',
			name: 'Iselde Wrenn',
			aliases: [],
			body: 'Harbour magistrate. She appointed [[Aldric Vane]].',
			language: null
		},
		{
			id: 'the-ashen-ledger',
			type: 'faction',
			name: 'The Ashen Ledger',
			aliases: [],
			body: 'A merchant bank that lends at knife point.',
			language: null
		},
		{
			id: 'the-valdoria-watch',
			type: 'faction',
			name: 'The Valdoria Watch',
			aliases: [],
			body: 'Three hundred and forty sworn, paid badly.',
			language: null
		},
		{
			id: 'the-gilded-rat',
			type: 'place',
			name: 'The Gilded Rat',
			aliases: ['Gilded Rat Tavern'],
			body: 'An inn kept by [[Mother Sennah]].',
			language: null
		},
		{
			id: 'mother-sennah',
			type: 'character',
			name: 'Mother Sennah',
			aliases: [],
			body: 'Keeps [[The Gilded Rat]].',
			language: null
		},
		{
			id: 'cairnmouth',
			type: 'place',
			name: 'Cairnmouth',
			aliases: [],
			body: 'A fishing town, unrelated to any of this.',
			language: null
		}
	],
	relations: [
		{ fromId: 'the-ashen-ledger', toId: 'aldric-vane', key: 'employs' },
		{ fromId: 'iselde-wrenn', toId: 'aldric-vane', key: 'appointed' },
		{ fromId: 'aldric-vane', toId: 'the-valdoria-watch', key: 'member_of' },
		{ fromId: 'the-gilded-rat', toId: 'mother-sennah', key: 'owned_by' }
	]
};

describe('buildCandidatePool', () => {
	it('finds hop-1 graph neighbours and scores them above hop-2', () => {
		const diff = semanticDiff(
			'Dismissed from the watch, he now answers to [[The Ashen Ledger]]. He still drinks at [[The Gilded Rat]].',
			'Dismissed from the watch, he now answers to [[The Ashen Ledger]]. He still drinks at [[The Gilded Rat]]. Word reached him of a routine review.'
		);
		const pool = buildCandidatePool(GRAPH, 'aldric-vane', diff);
		const byId = new Map(pool.map((c) => [c.entityId, c]));

		expect(byId.get('the-ashen-ledger')?.evidence[0]).toMatchObject({ kind: 'relation', hops: 1 });
		expect(byId.get('the-valdoria-watch')?.evidence[0]).toMatchObject({
			kind: 'relation',
			hops: 1
		});
		// cairnmouth is unreachable within 2 hops and unmentioned - never a candidate.
		expect(byId.has('cairnmouth')).toBe(false);
	});

	it('boosts a candidate that is both a graph neighbour and named in the new text', () => {
		const oldBody =
			'Dismissed from the watch, he now answers to [[The Ashen Ledger]]. He still drinks at [[The Gilded Rat]].';
		const newBody = `${oldBody}\n\nWord reached him that [[Iselde Wrenn]] is reviewing every appointment.`;
		const diff = semanticDiff(oldBody, newBody);
		const pool = buildCandidatePool(GRAPH, 'aldric-vane', diff);
		const byId = new Map(pool.map((c) => [c.entityId, c]));

		const iselde = byId.get('iselde-wrenn');
		const ledger = byId.get('the-ashen-ledger');
		expect(iselde).toBeDefined();
		expect(ledger).toBeDefined();
		// Iselde is a hop-1 relation *and* a forward mention; the Ledger is relation-only.
		expect(iselde!.score).toBeGreaterThan(ledger!.score);
	});

	it('recovers a candidate reachable only through a reverse mention, with no formal relation at all', () => {
		// The Gilded Rat is edited; Aldric Vane has no relation row to it, only a prose link
		// in his own body ("He still drinks at [[The Gilded Rat]]").
		const oldBody = 'An inn kept by [[Mother Sennah]].';
		const newBody = `${oldBody}\n\nSennah has started turning away [[The Ashen Ledger]] collectors at the door.`;
		const diff = semanticDiff(oldBody, newBody);
		const pool = buildCandidatePool(GRAPH, 'the-gilded-rat', diff);
		const byId = new Map(pool.map((c) => [c.entityId, c]));

		const aldric = byId.get('aldric-vane');
		expect(aldric).toBeDefined();
		expect(aldric!.evidence).toContainEqual(
			expect.objectContaining({ kind: 'mention', direction: 'reverse' })
		);
		// The Ledger is a forward mention in the new sentence.
		expect(byId.get('the-ashen-ledger')?.evidence).toContainEqual(
			expect.objectContaining({ kind: 'mention', direction: 'forward' })
		);
	});

	it('takes embedding matches only for a change no relation and no mention ties to anything', () => {
		const diff = semanticDiff('old', 'old new');
		const embeddingMatches = [{ entityId: 'far', similarity: 0.9, sourceSentence: 'Far off.' }];
		const entry = (id: string) => ({
			id,
			type: 'place',
			name: id,
			aliases: [],
			body: '',
			language: null
		});
		const entities = [entry('saved'), entry('near'), entry('far')];
		const pooled = (relations: CandidateGraph['relations']) =>
			buildCandidatePool({ entities, relations }, 'saved', diff, { embeddingMatches }).map((c) => [
				c.entityId,
				c.evidence.map((item) => item.kind)
			]);

		expect(pooled([])).toEqual([['far', ['embedding']]]);
		expect(pooled([{ fromId: 'saved', toId: 'near', key: 'ally_of' }])).toEqual([
			['near', ['relation']]
		]);
	});

	it('never quotes a reverse-mention sentence that straddles a :::secret fence (#559)', () => {
		// A body shaped the way a GM actually writes one: a fence closes, and the next
		// sentence starts on the line after the marker. The plain splitter treats `:::` as
		// ordinary prose and glues it to whichever paragraph it lands beside, so the
		// evidence a proposal quotes came back as markup joined to a sentence. This is the
		// evidence a GM reads before accepting, so a sentence nobody wrote is worse here
		// than on any display surface.
		const graph: CandidateGraph = {
			entities: [
				{
					id: 'the-gilded-rat',
					type: 'place',
					name: 'The Gilded Rat',
					aliases: [],
					body: 'An inn on the waterfront.',
					language: null
				},
				{
					id: 'mother-sennah',
					type: 'character',
					name: 'Mother Sennah',
					aliases: [],
					body: 'Keeps the house.\n\n:::secret\nShe was a fence for years.\n:::\nShe still runs [[The Gilded Rat]] every night.',
					language: null
				}
			],
			relations: []
		};
		const diff = semanticDiff('An inn on the waterfront.', 'An inn on the waterfront. It is busy.');
		const pool = buildCandidatePool(graph, 'the-gilded-rat', diff);
		const sennah = pool.find((c) => c.entityId === 'mother-sennah');
		expect(sennah).toBeDefined();

		// `kind` is the union's discriminant, so this narrows to the mention variant and
		// `sourceSentence` is typed rather than asserted.
		const quoted = sennah!.evidence
			.filter((e): e is Extract<CandidateEvidence, { kind: 'mention' }> => e.kind === 'mention')
			.map((e) => e.sourceSentence);
		expect(quoted.length).toBeGreaterThan(0);
		for (const sentence of quoted) {
			expect(sentence).not.toContain(':::');
		}
		// And the sentence that actually names the edited entity is the whole sentence,
		// not the tail of one the marker line was glued onto.
		expect(quoted).toContain('She still runs [[The Gilded Rat]] every night.');
	});

	it('throws for an edited entity id that is not in the graph', () => {
		expect(() => buildCandidatePool(GRAPH, 'does-not-exist', [])).toThrow();
	});
});

describe('a name written without its article (LOR-1711)', () => {
	it.each([
		['Il Registro Cenere', 'I debiti passano dal Registro Cenere.'],
		['I Custodi', 'Conosce la strada meglio dei Custodi.'],
		['The Watch', 'He left the Watch in spring.'],
		["L'Aquila", "Partì dall’Aquila all'alba."]
	])('%s is named by "%s"', (name, sentence) => {
		expect(namesEntityIn(sentence, name)).toBe(true);
	});

	it.each([
		['The Watch', 'Watch your step.'],
		['The Watch', 'They watch the gate.'],
		['The The', 'The road is closed.']
	])('%s is not named by "%s"', (name, sentence) => {
		expect(namesEntityIn(sentence, name)).toBe(false);
	});
});
