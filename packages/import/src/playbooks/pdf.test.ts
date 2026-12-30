import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadBuiltinPlaybook } from '../playbook.js';
import { InMemorySourceReader } from '../sources.js';
import { findSpan, runScriptedDocument, toolCallStep } from './test-support.js';

const FIXTURE_ROOT = fileURLToPath(new URL('../../test/fixtures/pdf/', import.meta.url));
const PDF_PATH = 'handout.pdf';

/**
 * `handout.pdf` (checked in, issue #46) is a real 2-page PDF: page 1 has a genuine text
 * layer (built with pandoc/weasyprint), page 2 is a rendered image with no text layer at
 * all (built with Pillow, merged in with `pdfunite`), i.e. a scanned page. There is no
 * real PDF renderer wired up yet (issue #39 is unclaimed, confirmed with ImportPipeline
 * over IRC), so this test supplies the reader's two halves directly rather than
 * pretending a text-extraction/rendering step ran: `handout.expected-text.txt` is
 * `pdftotext`'s actual output for page 1, reformatted into the `--- page N ---`
 * convention pdf.md documents, and `handout-page2.png` is `pdftoppm`'s actual render of
 * page 2 of this exact PDF - both derived from the checked-in binary, not fabricated.
 */
async function buildPdfSourceReader(): Promise<InMemorySourceReader> {
	const text = await readFile(`${FIXTURE_ROOT}handout.expected-text.txt`, 'utf8');
	const pageImage = await readFile(`${FIXTURE_ROOT}handout-page2.png`);
	return new InMemorySourceReader({
		files: { [PDF_PATH]: text },
		pages: {
			[`${PDF_PATH}#2`]: {
				mimeType: 'image/png',
				base64: pageImage.toString('base64'),
				width: 850,
				height: 1100
			}
		}
	});
}

describe('pdf playbook (issue #39, SPEC.md §6.6)', () => {
	it('loads through the real playbook loader', async () => {
		const playbook = await loadBuiltinPlaybook('pdf');
		expect(playbook.id).toBe('pdf');
		expect(playbook.tools).toContain('page_image');
	});

	it('reads page 1 as text and looks at page 2 through page_image, since it has none', async () => {
		const playbook = await loadBuiltinPlaybook('pdf');
		const sources = await buildPdfSourceReader();
		const { content: text } = await sources.read(PDF_PATH);

		expect(text).not.toContain('Warden Iset Nour'); // page 2's text is genuinely absent, only its image carries this fact

		const { events } = await runScriptedDocument({
			playbook,
			document: { id: 'doc-1', sourcePath: PDF_PATH },
			sources,
			steps: [
				toolCallStep([{ id: 't1', name: 'source_read', input: { path: PDF_PATH } }]),
				// page 2's text came back empty: look at it instead of guessing
				toolCallStep([{ id: 't2', name: 'page_image', input: { path: PDF_PATH, page: 2 } }]),
				toolCallStep([
					{
						id: 't3',
						name: 'entity_propose',
						input: {
							localId: 'e1',
							type: 'place',
							name: 'The Sunken Archive',
							aliases: [],
							summary: 'A flooded lower level of the old library, reachable only at low tide.',
							sourceRef: { documentId: 'doc-1' },
							evidenceSpan: { start: 0, end: 1 },
							page: 1,
							quote: 'The Sunken Archive is a flooded lower level',
							images: []
						}
					},
					{
						id: 't4',
						name: 'entity_propose',
						input: {
							localId: 'e2',
							type: 'character',
							name: 'Warden Iset Nour',
							aliases: [],
							summary:
								"Keeper of the eastern gate of Port Verity, per the handout's page 2 portrait. Answers only to the Council, never the garrison commander.",
							sourceRef: { documentId: 'doc-1' },
							evidenceSpan: { start: 0, end: 1 },
							page: 2,
							quote: 'Warden Iset Nour keeps the eastern gate.',
							images: []
						}
					}
				]),
				toolCallStep([{ id: 't5', name: 'checkpoint', input: { note: 'both pages done' } }]),
				toolCallStep([
					{ id: 't6', name: 'job_finish', input: { outcome: 'completed', summary: '' } }
				])
			]
		});

		// What a scanned page is charged by: it was looked at.
		expect(events.filter((e) => e.type === 'page_looked')).toEqual([
			expect.objectContaining({ documentId: 'doc-1', page: 2 })
		]);

		const entityProposals = events.filter(
			(e) => e.type === 'proposal' && e.proposal.kind === 'entity'
		);
		expect(entityProposals).toHaveLength(2);
		expect(entityProposals[1]).toMatchObject({
			proposal: { kind: 'entity', payload: { name: 'Warden Iset Nour', type: 'character' } }
		});

		// the step right after the page_image call must have escalated to the multimodal
		// purpose (gateway-driver.ts): step 1 reads text (import), step 2 issues page_image
		// itself (still import - the escalation applies to the *next* step), step 3 is where
		// the model actually looks at the rendered page and proposes from it (multimodal)
		const usageEvents = events.filter((e) => e.type === 'usage');
		expect(usageEvents[0]).toMatchObject({ purpose: 'import' });
		expect(usageEvents[1]).toMatchObject({ purpose: 'import' });
		expect(usageEvents[2]).toMatchObject({ purpose: 'multimodal' });

		const finished = events.find((e) => e.type === 'progress' && e.status === 'finished');
		expect(finished).toMatchObject({
			type: 'progress',
			status: 'finished',
			entityCount: 2,
			relationCount: 0
		});
	});

	it('asks once for the ties its quotes name and no relation joins, and no sooner than it has seen a page', async () => {
		const playbook = await loadBuiltinPlaybook('pdf');
		// Two pages of pictures, as a scan is: no text to check a reading against.
		const picture = { mimeType: 'image/png', base64: 'AA==', width: 1, height: 1 };
		const sources = new InMemorySourceReader({
			files: { [PDF_PATH]: '--- page 1 ---\n\n\n--- page 2 ---\n\n' },
			pages: { [`${PDF_PATH}#2`]: picture }
		});
		const entry = (id: string, type: string, name: string) => ({
			id,
			name: 'entity_propose',
			input: {
				localId: id,
				type,
				name,
				aliases: [],
				summary: name,
				sourceRef: { documentId: 'doc-1' },
				evidenceSpan: { start: 0, end: 0 },
				page: 2,
				quote: 'Warden Iset Nour keeps the eastern gate.',
				images: []
			}
		});
		const finish = (id: string) => ({
			id,
			name: 'job_finish',
			input: { outcome: 'completed', summary: '' }
		});

		const { events, model } = await runScriptedDocument({
			playbook,
			document: { id: 'doc-1', sourcePath: PDF_PATH },
			sources,
			steps: [
				toolCallStep([{ id: 't1', name: 'source_read', input: { path: PDF_PATH } }]),
				// Quoting a page in the step that renders it: nothing of it has been seen.
				toolCallStep([
					{ id: 't2', name: 'page_image', input: { path: PDF_PATH, page: 2 } },
					entry('early', 'character', 'Warden Iset Nour')
				]),
				toolCallStep([
					entry('e1', 'character', 'Warden Iset Nour'),
					entry('e2', 'place', 'eastern gate'),
					finish('t3')
				]),
				toolCallStep([
					{
						id: 't4',
						name: 'relation_propose',
						input: {
							fromLocalId: 'e1',
							toLocalId: 'e2',
							label: 'keeps',
							inverseLabel: 'kept by',
							cardinality: 'many_to_one',
							sourceRef: { documentId: 'doc-1' },
							evidenceSpan: { start: 0, end: 0 },
							page: 2,
							quote: 'Warden Iset Nour keeps the eastern gate.'
						}
					},
					finish('t5')
				])
			]
		});

		const kinds = events.flatMap((e) => (e.type === 'proposal' ? [e.proposal.kind] : []));
		expect(kinds).toEqual(['entity', 'entity', 'relation']);
		expect(model.doGenerateCalls).toHaveLength(4);
		expect(JSON.stringify(model.doGenerateCalls[3]!.prompt.at(-1))).toContain(
			'Not tied to: e2 eastern gate.'
		);
	});

	it('quotes the picture of a captioned page once seen, without counting it as a scanned page', async () => {
		const playbook = await loadBuiltinPlaybook('pdf');
		const sources = new InMemorySourceReader({
			files: { [PDF_PATH]: '--- page 1 ---\nFigure 1: the eastern gate.\n' },
			pages: {
				[`${PDF_PATH}#1`]: { mimeType: 'image/png', base64: 'AA==', width: 1, height: 1 }
			}
		});

		const { events } = await runScriptedDocument({
			playbook,
			document: { id: 'doc-1', sourcePath: PDF_PATH },
			sources,
			steps: [
				toolCallStep([{ id: 't1', name: 'page_image', input: { path: PDF_PATH, page: 1 } }]),
				toolCallStep([
					{
						id: 't2',
						name: 'entity_propose',
						input: {
							localId: 'e1',
							type: 'character',
							name: 'Warden Iset Nour',
							aliases: [],
							summary: 'Keeps the gate.',
							sourceRef: { documentId: 'doc-1' },
							evidenceSpan: { start: 0, end: 0 },
							page: 1,
							quote: 'Warden Iset Nour keeps the gate.',
							images: []
						}
					},
					{ id: 't3', name: 'job_finish', input: { outcome: 'completed', summary: '' } }
				])
			]
		});

		const proposed = events.flatMap((e) =>
			e.type === 'proposal' && e.proposal.kind === 'entity' ? [e.proposal.payload.pdf] : []
		);
		expect(proposed).toEqual([
			{ page: 1, quote: 'Warden Iset Nour keeps the gate.', pictured: true }
		]);
		expect(events.filter((e) => e.type === 'page_looked')).toEqual([]);
	});
});
