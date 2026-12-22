import { sentenceSpans } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { gmSentences, type AuthoredRevision } from '../src/queries/authorship.js';

const own = (history: AuthoredRevision[], entries: string[] = []) => {
	const last = history.at(-1)!;
	const entryNamed = (written: string) => (entries.includes(written) ? written : null);
	return gmSentences(history, last.id, sentenceSpans(last.body), entryNamed).map((s) => s.text);
};

describe('gmSentences', () => {
	it('keeps an accepted sentence the proposal\u2019s through a save that leaves the body alone', () => {
		const rows: AuthoredRevision[] = [
			{ id: '1', body: 'The GM wrote this.', authorKind: 'human' },
			{ id: '2', body: 'The GM wrote this. An accept added\nthis.', authorKind: 'ai_accepted' },
			// An alias saved: a human revision, the body as it was.
			{ id: '3', body: 'The GM wrote this. An accept added\nthis.', authorKind: 'human' }
		];
		expect(own(rows)).toEqual(['The GM wrote this.']);
		expect(own([...rows, { ...rows[2]!, id: '4' }])).toEqual(['The GM wrote this.']);
	});

	it('takes the earlier of two sentences left over, so a later twin cannot jump ahead', () => {
		// Aldo and Bera are entries, Zed is none.
		expect(
			own(
				[
					{ id: '1', body: 'He ruled [[Aldo]]. He ruled [[Aldo]].', authorKind: 'human' },
					{
						id: '2',
						body: 'He ruled [[Aldo]]. He ruled [[Bera]]. He ruled [[Aldo]].',
						authorKind: 'ai_accepted'
					},
					{ id: '3', body: 'He ruled [[Aldo]]. He ruled [[Zed]].', authorKind: 'human' }
				],
				['Aldo', 'Bera']
			)
		).toEqual(['He ruled [[Aldo]].']);
	});

	it('keeps a sentence the proposal\u2019s when a version that had it is brought back', () => {
		expect(
			own([
				{ id: '1', body: 'Kept.', authorKind: 'human' },
				{ id: '2', body: 'Kept. The AI\u2019s.', authorKind: 'ai_accepted' },
				// A save around it, the version that is later restored.
				{ id: '3', body: 'Kept now. The AI\u2019s.', authorKind: 'human' },
				{ id: '4', body: 'Kept now.', authorKind: 'human' },
				{ id: '5', body: 'Kept now. The AI\u2019s.', authorKind: 'human' }
			])
		).toEqual(['Kept now.']);
	});

	it('gives the GM back their own sentence, even in a version an accept wrote', () => {
		const rows: AuthoredRevision[] = [
			{ id: '1', body: 'Kept. Mine.', authorKind: 'human' },
			{ id: '2', body: 'Kept.', authorKind: 'human' }
		];
		for (const authorKind of ['human', 'ai_accepted'] as const) {
			expect(own([...rows, { id: '3', body: 'Kept. Mine.', authorKind }])).toEqual([
				'Kept.',
				'Mine.'
			]);
		}
	});
});
