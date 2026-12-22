import { sentenceSpans } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { gmSentences, type AuthoredRevision } from '../src/queries/authorship.js';

const own = (history: AuthoredRevision[]) => {
	const last = history.at(-1)!;
	return gmSentences(history, last.id, sentenceSpans(last.body), () => null).map((s) => s.text);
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

	it('gives the GM a sentence written again after it was taken out', () => {
		expect(
			own([
				{ id: '1', body: 'Kept.', authorKind: 'human' },
				{ id: '2', body: 'Kept. The AI\u2019s.', authorKind: 'ai_accepted' },
				{ id: '3', body: 'Kept.', authorKind: 'human' },
				{ id: '4', body: 'Kept. The AI\u2019s.', authorKind: 'human' }
			])
		).toEqual(['Kept.', 'The AI\u2019s.']);
	});
});
