import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ArchiveSourceReader, DEFAULT_ARCHIVE_LIMITS } from './archive.js';
import { documentsForPlaybook } from './documents.js';
import { htmlToText } from './kanka.js';
import { InMemorySourceReader } from './sources.js';

// The export of an invented world, in the shape Kanka writes today, one item in the 2023 one.
const FIXTURE = fileURLToPath(
	new URL('../test/fixtures/kanka/campaign-export.zip', import.meta.url)
);
const reader = ArchiveSourceReader.open(readFileSync(FIXTURE));
const kanka = reader.kanka()!;
const read = (path: string) => kanka.document(path)!;
const ELENYA = 'characters/elenya-duskwalker_5101.json';

describe('a Kanka export', () => {
	it('is one document per entry of a mapped kind that says something', async () => {
		const documents = await documentsForPlaybook('kanka', reader);
		expect(documents.map((d) => d.sourcePath)).toEqual([
			'characters/baron-corvain_5102.json',
			ELENYA,
			'items/the-vales-old-map.json',
			'locations/duskwood-vale_5201.json',
			'organisations/the-ashen-compact_5301.json'
		]);
	});

	it('gives the reader text, ties and names instead of JSON and ids', async () => {
		const { content } = await reader.read(ELENYA);
		expect(content).toBe(
			[
				'Name: Elenya Duskwalker',
				'Kind: character',
				'Title: Warden',
				'Image: entities/elenya.png',
				'Located in: Duskwood Vale (location)',
				'Member of: The Ashen Compact (organisation, Scout)',
				'Race: Wood Elf (race)',
				'Protects: Duskwood Vale (location)',
				'Level: 5',
				'Scar: A scar over one eye.',
				'',
				'A ranger who has patrolled Duskwood Vale for a decade & knows every trail in it.',
				'',
				'- Carries a bow',
				'',
				'Rumour:',
				"She was seen at the compact's camp, 5 times, says (unknown)."
			].join('\n')
		);
		expect(read(ELENYA).linkedText).toContain('patrolled [[Duskwood Vale]] for a decade');
	});

	it('keeps apart everything Kanka hides from players', () => {
		const { gmText, text, isPrivate } = read(ELENYA);
		expect(isPrivate).toBe(false);
		for (const secret of ['Informant of: Baron Corvain', 'deep water', 'daughter', 'Sworn']) {
			expect(gmText).toContain(secret);
			expect(text).not.toContain(secret);
		}
		// Led by a private entry: the sentence is the GM's own public words, the tie is not.
		const compact = read('organisations/the-ashen-compact_5301.json');
		expect(compact.gmText).toBe('Has member: Baron Corvain (character, Paymaster)');
		// Elenya's own entry says she is a member, so the compact's only lists her.
		expect(compact.text).toContain('Includes: Elenya Duskwalker (character, Scout)');
		expect(compact.text).toContain('led in secret by Baron Corvain');
		const baron = read('characters/baron-corvain_5102.json');
		expect(baron).toMatchObject({ isPrivate: true, gmText: '' });
	});

	// Kanka's `section_id` 1 is appearance and 2 personality, the part it can hide.
	it('hides the personality, not the appearance, when Kanka hides personality', () => {
		const { text, gmText } = read(ELENYA);
		expect(text).toContain('Scar: A scar over one eye.');
		expect(gmText).toContain('Fear: Elenya fears deep water.');
		expect(text).not.toContain('Fear');
	});

	it('never prints a hidden attribute or post that open text refers to', () => {
		const { text } = read(ELENYA);
		expect(text).not.toContain('Sworn');
		expect(text).not.toContain('The truth');
	});

	it('reads who made an item', () => {
		expect(read('items/the-vales-old-map.json').text).toContain(
			'Made by: Elenya Duskwalker (character)'
		);
	});

	it('reads a file of spaces or angle brackets at once', () => {
		const started = performance.now();
		for (const junk of [' ', '<', '<!--', '<script>']) htmlToText(junk.repeat(200_000));
		htmlToText(`[${'a'.repeat(200_000)}`);
		expect(performance.now() - started).toBeLessThan(2000);
	});

	it('reads an entry whose file is longer than the text a document may be', () => {
		const capped = ArchiveSourceReader.open(readFileSync(FIXTURE), {
			...DEFAULT_ARCHIVE_LIMITS,
			maxTextReadBytes: 200
		});
		expect(capped.kanka()!.documentPaths()).toEqual(kanka.documentPaths());
	});

	it('reads the shape of 2023: the kind, posts and relations beside the record', () => {
		const map = read('items/the-vales-old-map.json');
		expect(map).toMatchObject({ module: 'item', kind: 'item' });
		expect(map.text).toContain('A hand-drawn map marking Duskwood Vale');
		expect(map.text).toContain('Held by: Elenya Duskwalker (character)');
		expect(map.text).toContain('Margin:\nOne trail is scratched out.');
		expect(map.gmText).toBe('Belongs to: Elenya Duskwalker (character)');
	});

	it('is not taken for one when no file is an entry', () => {
		const vault = new InMemorySourceReader({
			files: {
				'a.json': '[{"entity_type":"character","name":"Iset"}]',
				'b.json': '{"name":"Iset","entity":{"note":"x"}}'
			}
		});
		expect(vault.kanka()).toBeNull();
	});

	it('turns editor HTML into lines', () => {
		expect(
			htmlToText(
				'<h2>Aldo</h2>\n<p>He&#39;s <strong>here</strong>.<br>Now.</p><table><tr><td>a</td> <td>b</td></tr></table>'
			)
		).toBe("Aldo\n\nHe's here.\nNow.\n\na | b");
	});
});
