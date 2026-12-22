/**
 * LOR-1598: the passage an import's progress page quotes under a proposal. It is cut from the
 * uploaded file at the proposal's own span, never inside a word, and a data file's syntax is
 * not quoted at all.
 */
import { describe, expect, it } from 'vitest';
import { importFeed } from './import-feed.ts';
import { storeUpload, tempUploadPath, type ImportJobRow, type ProposalRow } from './onboarding.ts';

async function quoteFor(fileName: string, content: string, end: number) {
	const { tempId } = await storeUpload(new TextEncoder().encode(content), fileName, 'reader');
	const [shown] = await importFeed({ artefactPath: tempUploadPath(tempId) } as ImportJobRow, [
		{
			id: tempId,
			evidence: { sourceRef: { path: fileName }, evidenceSpan: { start: 0, end } }
		} as unknown as ProposalRow
	]);
	return { quote: shown!.quote, path: shown!.path };
}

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

	it('quotes nothing from a data file, and keeps its path', async () => {
		expect(await quoteFor('mill.json', '{"name":"Mill Row"}', 12)).toEqual({
			quote: null,
			path: 'mill.json'
		});
	});
});
