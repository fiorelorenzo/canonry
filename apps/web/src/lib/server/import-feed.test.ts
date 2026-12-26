/**
 * LOR-1598: the passage an import's progress page quotes under a proposal. It is cut from the
 * uploaded file at the proposal's own span, never inside a word, and a data file's syntax is
 * not quoted at all.
 */
import { openUploadReader } from '@canonry/import';
import { describe, expect, it } from 'vitest';
import { importFeed } from './import-feed.ts';
import { storeUpload, tempUploadPath, type ImportJobRow, type ProposalRow } from './onboarding.ts';

/** Stores an upload and returns a way to ask the page's feed for the passage under it. */
async function proposalFrom(fileName: string, content: string, end: number, start = 0) {
	const { tempId } = await storeUpload(new TextEncoder().encode(content), fileName, 'reader');
	return async () => {
		const [shown] = await importFeed(
			{ artefactPath: tempUploadPath(tempId) } as ImportJobRow,
			[
				{
					id: tempId,
					evidence: { sourceRef: { path: fileName }, evidenceSpan: { start, end } }
				} as unknown as ProposalRow
			],
			'en'
		);
		return { quote: shown!.quote, path: shown!.path };
	};
}

const quoteFor = async (fileName: string, content: string, end: number, start = 0) =>
	(await proposalFrom(fileName, content, end, start))();

describe('the passage under an import proposal', () => {
	it('finishes the word it stops in and says the source goes on', async () => {
		const source = '# Mill Row\n\nMills run by the Millers Guild on the river.';
		expect(await quoteFor('mill.md', source, source.indexOf('llers'))).toEqual({
			quote: 'Mill Row Mills run by the Millers …',
			path: 'mill.md'
		});
		expect((await quoteFor('mill.md', source, source.length)).quote).toBe(
			'Mill Row Mills run by the Millers Guild on the river.'
		);
	});

	it('starts at a whole word and drops the marks of the list it was in', async () => {
		const source = 'The warden is a sister of the Clergy. • Don Luca Rinucci • Antonio Sedda';
		const from = async (at: string) =>
			(await quoteFor('clergy.txt', source, source.length, source.indexOf(at))).quote;
		expect(await from('rden is')).toBe(
			'warden is a sister of the Clergy. Don Luca Rinucci; Antonio Sedda'
		);
		expect(await from('gy. •')).toBe('Don Luca Rinucci; Antonio Sedda');
		expect(await from('• Antonio')).toBe('Antonio Sedda');
	});

	it('keeps the sentence a span begins in, and a rating made of dots', async () => {
		const source = 'Aldo keeps the mill. • Bea sells rope.\nStrength ●●●○○';
		const from = async (at: string) =>
			(await quoteFor('mill.txt', source, source.length, source.indexOf(at))).quote;
		expect(await from('ldo keeps')).toBe('Aldo keeps the mill. Bea sells rope. Strength ●●●○○');
		expect(await from('rength')).toBe('Strength ●●●○○');
	});

	it('does not wait for a reader, and quotes once one is free', async () => {
		const ask = await proposalFrom('mill.md', 'Mill Row', 8);
		const bytes = new TextEncoder().encode('x');
		const held = [
			await openUploadReader(bytes, 'a.txt'),
			await openUploadReader(bytes, 'b.txt'),
			await openUploadReader(bytes, 'c.txt')
		];
		try {
			// Nothing is kept of the asking that found no reader.
			expect(await ask()).toEqual({ quote: null, path: null });
		} finally {
			for (const reader of held) reader.close();
		}
		expect(await ask()).toEqual({ quote: 'Mill Row', path: 'mill.md' });
	}, 30_000);

	it('quotes nothing from a data file, and keeps its path', async () => {
		expect(await quoteFor('mill.json', '{"name":"Mill Row"}', 12)).toEqual({
			quote: null,
			path: 'mill.json'
		});
	});
});
