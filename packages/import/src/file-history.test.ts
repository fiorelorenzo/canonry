/**
 * LOR-1323: what a file counts as when it is priced. A PDF page with no readable text is read
 * as an image, so it counts as 2,500 characters.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ArchiveSourceReader } from './archive.js';
import { readFileForImport } from './file-history.js';
import { extractPdfPageTexts } from './pdf.js';
import { textlessPdf } from './test-pdf.js';

describe('the pages a PDF counts as', () => {
	it('counts 2,500 characters for a scanned page, added to the text of the others', async () => {
		const handout = new Uint8Array(
			await readFile(fileURLToPath(new URL('../test/fixtures/pdf/handout.pdf', import.meta.url)))
		);
		const reader = ArchiveSourceReader.open(
			zipSync({ 'scan.pdf': textlessPdf(40), 'mixed.pdf': handout })
		);

		expect((await readFileForImport(reader, 'scan.pdf')).pages).toBe(10);
		// A page of text and a scanned one: both are counted.
		const [written] = await extractPdfPageTexts(handout);
		expect(await readFileForImport(reader, 'mixed.pdf')).toMatchObject({
			pages: 1,
			scan: { textChars: written!.length, scanned: 1 }
		});
	});
});
