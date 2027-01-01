/**
 * Files built to hold the web process (LOR-1971), each read or refused at once. The inputs are
 * built outside the timed part, and are small enough that a reader that regressed fails the
 * time or runs out of memory in the test's own worker rather than taking the machine.
 */
import { deflateRawSync } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ArchiveSourceReader, DEFAULT_ARCHIVE_LIMITS } from './archive.js';
import { documentsForPlaybook, walkAllPaths } from './documents.js';
import { extractDocxText, MAX_DOCX_TAGS } from './docx.js';
import { ImageTooLargeError } from './images.js';
import { expandOneNoteMhtml } from './mhtml.js';
import { cabinetCost, newOneStoreInstance } from './onestore.js';
import { uploadRefusalReason, type UploadRefusalReason } from './refusal.js';
import { ONESTORE_SECTION_GUID, sniffUpload } from './upload-format.js';
import { UploadBudget } from './budget.js';

const text = (value: string) => new TextEncoder().encode(value);

async function atOnce<T>(run: () => T | Promise<T>): Promise<T> {
	const started = performance.now();
	const result = await run();
	expect(performance.now() - started).toBeLessThan(1000);
	return result;
}

async function refused(upload: () => unknown, reason: UploadRefusalReason): Promise<void> {
	await atOnce(async () => {
		try {
			await upload();
		} catch (error) {
			expect(uploadRefusalReason(error)).toBe(reason);
			return;
		}
		throw new Error('the upload was read');
	});
}

const readHtml = (html: string) =>
	ArchiveSourceReader.openUpload(text(html), 'page.html').read('page.html');

describe('a hostile HTML page', () => {
	it('lays out no table of half a billion slots', async () => {
		const row = '<tr><td rowspan=1000 colspan=1000>x</td></tr>';
		const html = `<table>${row.repeat(1000)}</table>`;
		const { content } = await atOnce(() => readHtml(html));
		expect(content).toBe(html);
	});

	it('walks no grid one wide row makes large', async () => {
		const html = `<table><tr>${'<td colspan=1000></td>'.repeat(200)}</tr>${'<tr></tr>'.repeat(2_000)}</table>`;
		await atOnce(() => readHtml(html));
	});

	it.each([
		['<style>', '<style>'.repeat(60_000)],
		['<table>', '<table><td>'.repeat(40_000)],
		['<tr>', `<table><td></td>${'<tr>'.repeat(60_000)}</table>`],
		['<td ', `<table><tr>${'<td '.repeat(60_000)}></tr></table>`],
		['<!--', `<table><tr><td>${'<!--'.repeat(60_000)}</td></tr></table>`],
		['<', `<table><tr><td>${'<'.repeat(200_000)}</td></tr></table>`]
	])('reads a page of unclosed %s', async (_, html) => {
		await atOnce(() => readHtml(html));
	});

	it('reads a long page only so far, and says it was cut', async () => {
		const read = await atOnce(() => readHtml(`<p>a</p><p class="${'x'.repeat(20_000_000)}">b</p>`));
		expect(read.truncated).toBe(true);
		expect(read.content.length).toBeLessThanOrEqual(DEFAULT_ARCHIVE_LIMITS.maxTextReadBytes);
	});
});

const limits = {
	maxParts: DEFAULT_ARCHIVE_LIMITS.maxEntries,
	maxPartBytes: DEFAULT_ARCHIVE_LIMITS.maxEntryUncompressedBytes,
	maxTotalBytes: DEFAULT_ARCHIVE_LIMITS.maxTotalUncompressedBytes
};

/** A OneNote single file export of this body, with these resources beside it. */
function mht(body: string, resources: string[] = [], head = ''): Uint8Array {
	const part = (type: string, location: string, content: string) =>
		`--b\r\nContent-Type: ${type}\r\nContent-Location: ${location}\r\n\r\n${content}\r\n`;
	return text(
		'MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="b"\r\n\r\n' +
			part('text/html', 'file:///C:/x/page.htm', `<html>${head}<body>${body}`) +
			resources.map((name) => part('image/png', `file:///C:/x/${name}`, 'p')).join('') +
			'--b--\r\n'
	);
}

const page = (content: string) => `<div style='border-width:100%'>${content}</div>`;
const expand = (data: Uint8Array) => expandOneNoteMhtml(data, { notebookName: 'n.mht', limits });

describe('a hostile single file web page', () => {
	it.each([
		['<div ', `${page('<p>A</p>')}${'<div '.repeat(100_000)}`],
		['<p>', page('<p>'.repeat(60_000))],
		['<head>', `${page('<p>A</p>')}${'<head>'.repeat(60_000)}`],
		['dots and spaces in a title', page(`<p>a${' .'.repeat(100_000)}a</p>`)],
		['an unclosed link', page(`<p>A</p><a href="onenote:#${'a'.repeat(100_000)}`)]
	])('reads a page of %s', async (_, body) => {
		const data = mht(body);
		await atOnce(() => expand(data));
	});

	it('refuses a resource named at every byte of a page', async () => {
		const data = mht(page(`<p>A</p>${'a'.repeat(3_000_000)}`), ['a']);
		await refused(
			() =>
				expandOneNoteMhtml(data, {
					notebookName: 'n.mht',
					limits: { ...limits, maxPartBytes: 4_000_000 }
				}),
			'too_large_unpacked'
		);
	});

	it('reads a thousand pages beside thousands of resources at one deep location', async () => {
		const data = mht(
			page('<p>A</p>').repeat(1_000),
			Array<string>(9_999).fill(`${'a/'.repeat(500)}a`)
		);
		const started = performance.now();
		expect(expand(data)).toHaveLength(1_000);
		expect(performance.now() - started).toBeLessThan(3_000);
	});

	it('refuses more pages and resources than can be matched', async () => {
		// No two locations start alike, so each would be searched for on its own.
		const names = Array.from({ length: 5_000 }, (_, i) => `${String.fromCharCode(256 + i)}.png`);
		const data = mht(page(`<p>${'A'.repeat(2_000)}</p>`).repeat(5_000), names);
		await refused(() => expand(data), 'too_many');
	});
});

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function docx(body: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
	return zipSync({
		'[Content_Types].xml': strToU8(
			'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
		),
		'word/document.xml': strToU8(
			`<w:document xmlns:w="${WORD}"><w:body>${body}</w:body></w:document>`
		),
		...extra
	});
}

const paragraph = (words: string) => `<w:p><w:r><w:t>${words}</w:t></w:r></w:p>`;

describe('a hostile Word document', () => {
	const bomb = docx(paragraph(' '.repeat(60 * 1024 * 1024)));

	it('is refused when it unpacks to far more than a document holds', async () => {
		await refused(() => ArchiveSourceReader.openUpload(bomb, 'a.docx'), 'too_large_unpacked');
	});

	it('is refused inside an archive too', async () => {
		const archive = zipSync({ 'a.docx': bomb, 'b.txt': text('b') }, { level: 0 });
		await refused(() => ArchiveSourceReader.openUpload(archive, 'a.zip'), 'too_large_unpacked');
	});

	it('is refused for more tags than can be read', async () => {
		const tags = docx('<w:p/>'.repeat(600_000));
		await refused(() => ArchiveSourceReader.openUpload(tags, 'a.docx'), 'too_large_unpacked');
	});

	it('is refused with its neighbours when together they unpack to too much', async () => {
		const one = docx(paragraph(' '.repeat(7 * 1024 * 1024)));
		const archive = zipSync(
			Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${i}.docx`, one]))
		);
		await refused(() => ArchiveSourceReader.openUpload(archive, 'a.zip'), 'too_large_unpacked');
	});

	it('is refused with its neighbours when together they hold too many tags', async () => {
		const one = docx('<w:p/>'.repeat(MAX_DOCX_TAGS - 10));
		const archive = zipSync(
			Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`${i}.docx`, one]))
		);
		await refused(() => ArchiveSourceReader.openUpload(archive, 'a.zip'), 'too_large_unpacked');
	});

	it('is read in seconds at the most tags it may hold', async () => {
		// Empty paragraphs, the most that fit beside the handful of tags around them.
		const bytes = docx('<w:p/>'.repeat(MAX_DOCX_TAGS - 10));
		const started = performance.now();
		await extractDocxText(bytes);
		// Some 2.5 s; the rest is room for a loaded runner.
		expect(performance.now() - started).toBeLessThan(15_000);
	});

	it('gives its text, and reads no picture', async () => {
		const bytes = docx(paragraph('The lamp is lit.'), {
			'word/media/image1.png': new Uint8Array(8 * 1024 * 1024)
		});
		const { text: read } = await atOnce(() => extractDocxText(bytes));
		expect(read).toBe('The lamp is lit.\n');
	});

	it('reads a link of spaces at once', async () => {
		const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
		const bytes = docx(
			`<w:p><w:hyperlink r:id="h" xmlns:r="${RELATIONSHIPS}"><w:r><w:t>go</w:t></w:r></w:hyperlink></w:p>`,
			{
				'word/_rels/document.xml.rels': strToU8(
					'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
						`<Relationship Id="h" Type="${RELATIONSHIPS}/hyperlink" Target="x:${' '.repeat(100_000)}x" TargetMode="External"/>` +
						'</Relationships>'
				)
			}
		);
		const { text: read } = await atOnce(() => extractDocxText(bytes));
		expect(read).toBe('go\n');
	});
});

/** A zip whose directory lists `names` over one stored body, each declaring `declared` bytes. */
function sharedBody(names: string[], body: Uint8Array, declared: number): Uint8Array {
	const local = Buffer.alloc(30 + 1);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt32LE(body.length, 18);
	local.writeUInt32LE(declared, 22);
	local.writeUInt16LE(1, 26);
	local.write('a', 30);
	const directory = names.map((name) => {
		const entry = Buffer.alloc(46 + name.length);
		entry.writeUInt32LE(0x02014b50, 0);
		entry.writeUInt32LE(body.length, 20);
		entry.writeUInt32LE(declared, 24);
		entry.writeUInt16LE(name.length, 28);
		entry.write(name, 46);
		return entry;
	});
	const central = Buffer.concat(directory);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(names.length, 8);
	end.writeUInt16LE(names.length, 10);
	end.writeUInt32LE(central.length, 12);
	end.writeUInt32LE(local.length + body.length, 16);
	return new Uint8Array(Buffer.concat([local, body, central, end]));
}

describe('the pictures inside a Word document (LOR-2259)', () => {
	it('are charged to the upload’s allowance, and the rest is refused as too large', async () => {
		const media: Record<string, Uint8Array> = {};
		for (let i = 0; i < 30; i += 1) media[`word/media/${i}.png`] = new Uint8Array(100_000);
		media['word/media/large.png'] = new Uint8Array(3_000_000);
		const reader = ArchiveSourceReader.open(
			zipSync({ 'a.docx': docx(paragraph('The lamp is lit.'), media) }),
			{ ...DEFAULT_ARCHIVE_LIMITS, maxTotalUncompressedBytes: 2_000_000 }
		);
		const { files } = await reader.picturesInside('a.docx');

		let bytes = 0;
		const refused: string[] = [];
		await atOnce(async () => {
			for (const path of files) {
				try {
					bytes += Buffer.from((await reader.readBinary(path)).base64, 'base64').byteLength;
				} catch (error) {
					expect(error).toBeInstanceOf(ImageTooLargeError);
					refused.push(path);
				}
			}
		});

		expect(bytes).toBeLessThanOrEqual(2_000_000);
		expect(refused).toContain('a.docx/word/media/large.png');
		expect(refused.length).toBeGreaterThan(10);
		// One read already is not charged again.
		await expect(reader.readBinary(files[0]!)).resolves.toMatchObject({ mimeType: 'image/png' });
	});
});

describe('a hostile archive', () => {
	it('is refused when its entries share their bytes', async () => {
		const names = Array.from({ length: 5_000 }, (_, i) => `${i}.txt`);
		const archive = sharedBody(names, new Uint8Array(1024 * 1024), 0);
		await refused(() => ArchiveSourceReader.open(archive), 'too_large_unpacked');
	});

	it('lists thousands of nested folders at once', async () => {
		const deep = Object.fromEntries(
			Array.from({ length: 2_000 }, (_, i) => [`${i}/${'a/'.repeat(50)}n.txt`, text('n')])
		);
		const reader = ArchiveSourceReader.open(zipSync(deep));
		expect(await atOnce(() => walkAllPaths(reader))).toHaveLength(2_000);
	});

	it('is refused for a path thousands of folders deep', async () => {
		const archive = zipSync({ [`${'a/'.repeat(20_000)}n.txt`]: text('n') });
		await refused(() => ArchiveSourceReader.open(archive), 'unsafe_path');
	});

	it('lets others run while it reads hundreds of pages of wide tables', async () => {
		// Just inside what one page may lay out, and a few kilobytes of markup.
		const table = `<table><tr><td rowspan=500 colspan=999></td></tr>${'<tr></tr>'.repeat(499)}</table>`;
		const pages = Object.fromEntries(
			Array.from({ length: 500 }, (_, i) => [`${i}.html`, text(`<p>${i}</p>${table}`)])
		);
		const reader = ArchiveSourceReader.open(zipSync(pages));

		let last = performance.now();
		let longest = 0;
		const ticking = setInterval(() => {
			longest = Math.max(longest, performance.now() - last);
			last = performance.now();
		}, 5);
		const started = performance.now();
		const documents = await documentsForPlaybook('generic', reader);
		clearInterval(ticking);

		expect(documents).toHaveLength(500);
		expect(performance.now() - started).toBeLessThan(8_000);
		expect(longest).toBeLessThan(1_000);
		// A page reads the same however much was read in between.
		const again = await reader.read('0.html');
		expect((await reader.read('0.html')).content).toBe(again.content);
		expect(again.content.length).toBeLessThan(table.length);
	});

	it('is sniffed at once, however often a printed page says OneNote', async () => {
		const pdf = text(`%PDF-1.7\n${'OneNote'.repeat(3_000_000)}`);
		expect((await atOnce(() => sniffUpload(pdf))).printedFromOneNote).toBe(false);
	});
});

/** A cabinet of one MSZIP folder holding `files`, each of `size` zero bytes as declared. */
function cabinet(
	files: { size: number; offset: number; name?: number[]; folder?: number }[],
	blocks = 0
): Uint8Array {
	const block = Buffer.concat([Buffer.from('CK'), deflateRawSync(Buffer.alloc(32768))]);
	const data = Buffer.alloc(8 + block.length);
	data.writeUInt16LE(block.length, 4);
	data.writeUInt16LE(32768, 6);
	block.copy(data, 8);
	const entries = files.map((file, i) => {
		const name = file.name ?? [...Buffer.from(`${i}.one`)];
		const entry = Buffer.alloc(16 + name.length + 1);
		entry.writeUInt32LE(file.size, 0);
		entry.writeUInt32LE(file.offset, 4);
		entry.writeUInt16LE(file.folder ?? 0, 8);
		entry.set(name, 16);
		return entry;
	});
	const header = Buffer.alloc(36 + 8);
	header.write('MSCF', 0);
	header.writeUInt32LE(44, 16);
	header.writeUInt8(3, 24);
	header.writeUInt8(1, 25);
	header.writeUInt16LE(1, 26);
	header.writeUInt16LE(files.length, 28);
	header.writeUInt32LE(44 + entries.reduce((sum, entry) => sum + entry.length, 0), 36);
	header.writeUInt16LE(blocks, 40);
	header.writeUInt16LE(1, 42);
	const bytes = Buffer.concat([header, ...entries, ...Array<Buffer>(blocks).fill(data)]);
	bytes.writeUInt32LE(bytes.length, 8);
	return new Uint8Array(bytes);
}

describe('a hostile notebook', () => {
	it('is refused when it says it unpacks to far more than it may', async () => {
		const data = cabinet([{ size: 600 * 1024 * 1024, offset: 0 }], 19_200);
		await refused(() => ArchiveSourceReader.openUpload(data, 'n.onepkg'), 'too_large_unpacked');
	});

	it('is refused when its files share their bytes', async () => {
		const data = cabinet(
			Array.from({ length: 2_000 }, () => ({ size: 100_000, offset: 0 })),
			4
		);
		await refused(() => ArchiveSourceReader.openUpload(data, 'n.onepkg'), 'too_large_unpacked');
	});

	it('is refused when its files sit at the end of a large one', async () => {
		const large = 100 * 1024 * 1024;
		const data = cabinet(
			[
				{ size: large, offset: 0 },
				...Array.from({ length: 9_999 }, () => ({ size: 0, offset: large }))
			],
			4
		);
		await refused(() => ArchiveSourceReader.openUpload(data, 'n.onepkg'), 'too_large_unpacked');
	});

	it('is refused when two of its names read alike', async () => {
		// Different bytes, both invalid as UTF-8: the parser decodes them to one name and would
		// read the first, large, file again for the second, which declares nothing.
		const data = cabinet(
			[
				{ size: 100 * 1024 * 1024, offset: 0, name: [0x80] },
				{ size: 0, offset: 0, folder: 1, name: [0x81] }
			],
			4
		);
		await refused(() => ArchiveSourceReader.openUpload(data, 'n.onepkg'), 'too_large_unpacked');
	});

	it('is refused for a short block before the last, which every file would load again', async () => {
		const data = cabinet([{ size: 1, offset: 0 }], 3);
		// The first block's unpacked size, in its header where the folder says the blocks start.
		new DataView(data.buffer, data.byteOffset).setUint16(
			new DataView(data.buffer, data.byteOffset).getUint32(36, true) + 6,
			0,
			true
		);
		await refused(() => ArchiveSourceReader.openUpload(data, 'n.onepkg'), 'damaged');
		expect(() => cabinetCost(data)).toThrow('short block');
	});

	it('leaves a real notebook of hundreds of megabytes inside the allowance', () => {
		// 300 MB in one folder as 20 sections, or 100 MB as 60: what each costs is its own end.
		for (const [megabytes, sections] of [
			[300, 20],
			[100, 60]
		] as const) {
			const size = Math.floor((megabytes * 1024 * 1024) / sections);
			const data = cabinet(
				Array.from({ length: sections }, (_, i) => ({ size, offset: i * size })),
				0
			);
			const { unpacked, work } = cabinetCost(data);
			const budget = new UploadBudget(DEFAULT_ARCHIVE_LIMITS.maxTotalUncompressedBytes);
			expect(budget.take('unpackedBytes', unpacked)).toBe(true);
			expect(budget.take('cabinetWork', work)).toBe(true);
		}
	});

	it('holds more OneNote files in an archive than are read', async () => {
		const section = Buffer.alloc(1024);
		section.set(ONESTORE_SECTION_GUID);
		const archive = zipSync(
			Object.fromEntries(Array.from({ length: 1_001 }, (_, i) => [`${i}.one`, section]))
		);
		const reader = ArchiveSourceReader.open(archive);
		await refused(() => reader.prepare(), 'too_many');
	});

	it('has a parser whose memory stops at 1 GiB', () => {
		const { memory } = newOneStoreInstance().exports as { memory: { grow(pages: number): number } };
		expect(() => memory.grow(16_384)).toThrow(RangeError);
	});
});

describe('a hostile Kanka export', () => {
	const entry = (id: number, extra: Record<string, unknown> = {}) =>
		JSON.stringify({ entity: { id, name: `E${id}`, type_id: 1, ...extra }, id });

	const kankaOf = (files: Record<string, string>) =>
		ArchiveSourceReader.open(
			zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, text(v)])), {
				level: 1
			})
		);

	it('is refused for a record no entry is as large as', async () => {
		const reader = kankaOf({
			'characters/a.json': entry(1, { entry: 'x'.repeat(9_000_000) }),
			'characters/b.json': entry(2)
		});
		await refused(() => reader.kanka(), 'kanka_too_large');
	});

	const documents = (files: Record<string, string>) => {
		const reader = kankaOf(files);
		return atOnce(() => {
			const kanka = reader.kanka()!;
			return kanka.documentPaths().map((path) => kanka.document(path)!);
		});
	};

	it('answers thousands of references to posts at once', async () => {
		const files = Object.fromEntries(
			Array.from({ length: 3_000 }, (_, i) => [`characters/${i}.json`, entry(i + 1)])
		);
		files['characters/z.json'] = entry(9999, { entry: '[post:5]'.repeat(100_000) });
		await documents(files);
	});

	it('pairs thousands of mirrored ties and memberships at once', async () => {
		const ties = (target: number, from: number, mirror: number) =>
			Array.from({ length: 10_000 }, (_, i) => ({
				id: from + i,
				mirror_id: mirror + i,
				target_id: target,
				relation: 'r'
			}));
		await documents({
			'characters/a.json': entry(1, {
				relationships: ties(2, 100_000, 1),
				organisationMemberships: Array.from({ length: 20_000 }, () => ({ organisation_id: 7 }))
			}),
			'characters/b.json': entry(2, { relationships: ties(1, 1, 100_000) }),
			'organisations/o.json': JSON.stringify({
				id: 5,
				entity: {
					id: 3,
					name: 'O',
					type_id: 4,
					members: Array.from({ length: 20_000 }, () => ({ character_id: 1 }))
				}
			})
		});
	});

	it('puts no more into an entry than a bounded amount through its references', async () => {
		const [made] = await documents({
			'characters/a.json': entry(1, {
				attributes: [{ id: 1, name: 'long', value: 'x'.repeat(1_000_000) }],
				entry: '{attribute:1}'.repeat(10_000)
			})
		});
		expect(made!.text.length).toBeLessThan(20 * 1024 * 1024);
	});
});
