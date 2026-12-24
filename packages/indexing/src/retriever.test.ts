/** How the two legs of a search become one ranking (LOR-1260). */
import { describe, expect, it } from 'vitest';
import { fuseHits, type RetrievalHit } from './retriever.js';

const hit = (chunkId: string, score: number) => ({ chunkId, score }) as RetrievalHit;
const ids = (hits: RetrievalHit[]) => hits.map((h) => h.chunkId);

describe('fuseHits', () => {
	it('puts a passage both legs found above one that leads a single leg', () => {
		const legs = {
			dense: [hit('meaning', 0.8), hit('both', 0.6)],
			keyword: [hit('words', 0.3), hit('both', 0.6)]
		};
		// Ties on rank go to the more similar passage.
		expect(ids(fuseHits(legs))).toEqual(['both', 'meaning', 'words']);
		expect(fuseHits(legs)[0]!.score).toBe(0.6);
		expect(ids(fuseHits(legs, { topK: 2 }))).toEqual(['both', 'meaning']);
	});

	it('holds each leg to its own similarity, the words leg to the lower one', () => {
		const legs = {
			dense: [hit('near', 0.35), hit('far', 0.34)],
			keyword: [hit('named', 0.2), hit('stray', 0.19)]
		};
		expect(ids(fuseHits(legs))).toEqual(['near', 'named']);
		expect(ids(fuseHits(legs, { threshold: 0.3, keywordThreshold: 0.1 }))).toEqual([
			'near',
			'named',
			'far',
			'stray'
		]);
	});

	it('returns nothing when no passage is near by meaning, whatever the words found', () => {
		const legs = {
			dense: [hit('far', 0.34)],
			keyword: [hit('named', 0.3), hit('far', 0.34)]
		};
		expect(fuseHits(legs)).toEqual([]);
		expect(ids(fuseHits(legs, { threshold: 0.3 }))).toEqual(['far', 'named']);
	});
});
