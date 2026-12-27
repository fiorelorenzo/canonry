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

/** A PDF of `pages` empty pages: nothing on any of them to read. */
function textlessPdf(pages: number): Uint8Array {
	const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ');
	const objects = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
		...Array<string>(pages).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>')
	];
	let body = '%PDF-1.4\n';
	const offsets = objects.map((object, i) => {
		const at = body.length;
		body += `${i + 1} 0 obj\n${object}\nendobj\n`;
		return `${String(at).padStart(10, '0')} 00000 n \n`;
	});
	const xref = body.length;
	body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}`;
	body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(body);
}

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
