/**
 * The pages of a corpus as its labels name them, whatever format it is imported in.
 *
 * | corpus   | a page is                       | its id                                   |
 * | -------- | ------------------------------- | ---------------------------------------- |
 * | onenote  | a page of the `.onepkg` export  | its title, `#2` for a repeated one       |
 * | markdown | a note                          | its path without the extension           |
 * | kanka    | a record                        | its path without the extension           |
 * | pdf      | a physical page                 | `p1`, `p2`, ...                          |
 *
 * The text is what the product's own reader finds, as plain text: the labels' quotes are copied
 * from it and checked against it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ArchiveSourceReader, extractPdfPageTexts, type SourceReader } from '@canonry/import';
import { z } from 'zod';
import { extractCorpus, readManifest, type CorpusEntry } from './corpora.js';

export interface Page {
	id: string;
	text: string;
}

const NAMED_ENTITIES: Record<string, string> = {
	nbsp: ' ',
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	agrave: 'à',
	egrave: 'è',
	eacute: 'é',
	igrave: 'ì',
	ograve: 'ò',
	ugrave: 'ù',
	Egrave: 'È',
	Agrave: 'À',
	lsquo: '‘',
	rsquo: '’',
	ldquo: '“',
	rdquo: '”',
	laquo: '«',
	raquo: '»',
	hellip: '…',
	ndash: '–',
	mdash: '—',
	deg: '°'
};

export function htmlToText(html: string): string {
	return html
		.replace(/<(head|script|style)\b[\s\S]*?<\/\1>/gi, '')
		.replace(/<\/?(p|div|br|li|ul|ol|tr|td|th|table|h[1-6]|blockquote)\b[^>]*>/gi, '\n')
		.replace(/<[^>]*>/g, '')
		.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
			if (name[0] !== '#') return NAMED_ENTITIES[name] ?? whole;
			const hex = name[1] === 'x' || name[1] === 'X';
			return String.fromCodePoint(Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10));
		})
		.replace(/[^\S\n]+/g, ' ')
		.replace(/ ?\n[\n ]*/g, '\n')
		.trim();
}

/** Text as a quote is compared: composed, with every run of space as one. */
export function flatten(text: string): string {
	return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** A title as two exports of one page both give it. */
export function titleKey(title: string): string {
	return flatten(title).toLowerCase();
}

export async function filesUnder(reader: SourceReader, at = ''): Promise<string[]> {
	const out: string[] = [];
	for (const entry of await reader.list(at)) {
		if (entry.kind === 'directory') out.push(...(await filesUnder(reader, entry.path)));
		else out.push(entry.path);
	}
	return out;
}

/** The pages of one OneNote export with real pages (`.onepkg`, `.one`, `.mht`), in its order. */
export async function oneNotePages(file: string): Promise<Page[]> {
	const reader = ArchiveSourceReader.openUpload(readFileSync(file), path.basename(file));
	const seen = new Map<string, number>();
	const pages: Page[] = [];
	for (const name of await filesUnder(reader)) {
		if (!/\.html?$/i.test(name)) continue;
		const title = flatten(path.basename(name).replace(/\.html?$/i, ''));
		const nth = (seen.get(titleKey(title)) ?? 0) + 1;
		seen.set(titleKey(title), nth);
		pages.push({
			id: nth === 1 ? title : `${title}#${nth}`,
			text: htmlToText((await reader.read(name)).content)
		});
	}
	return pages;
}

/** The text of a Kanka record: its name, and every `entry` in it, however deep. */
function kankaText(value: unknown, out: string[]): string[] {
	if (Array.isArray(value)) {
		for (const item of value) kankaText(item, out);
		return out;
	}
	const record = z.record(z.string(), z.unknown()).safeParse(value).data;
	if (!record) return out;
	for (const [key, item] of Object.entries(record)) {
		if ((key === 'name' || key === 'title' || key === 'type') && typeof item === 'string') {
			out.push(item);
		} else if (key === 'entry' && typeof item === 'string') {
			out.push(htmlToText(item));
		} else kankaText(item, out);
	}
	return out;
}

/** Every file under a directory, as paths from it, sorted. */
export function walkFiles(dir: string): string[] {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
		.sort();
}

async function pagesIn(entry: CorpusEntry, dir: string): Promise<Page[]> {
	const files = walkFiles(dir);
	const withoutExtension = (name: string) => name.replace(/\.[^./]+$/, '');
	switch (entry.format) {
		case 'onenote': {
			const notebook = files.find((name) => name.endsWith('.onepkg'));
			if (!notebook) throw new Error(`${entry.id} holds no .onepkg to name its pages from`);
			return oneNotePages(path.join(dir, notebook));
		}
		case 'pdf': {
			const [file] = files;
			const texts = await extractPdfPageTexts(readFileSync(path.join(dir, file!)));
			return texts.map((text, at) => ({ id: `p${at + 1}`, text }));
		}
		case 'kanka':
			return files
				.filter((name) => name.endsWith('.json'))
				.map((name) => ({
					id: withoutExtension(name),
					text: [
						...new Set(kankaText(JSON.parse(readFileSync(path.join(dir, name), 'utf8')), []))
					].join('\n')
				}));
		default:
			return files
				.filter((name) => /\.(md|markdown|txt)$/i.test(name))
				.map((name) => ({
					id: withoutExtension(name),
					text: readFileSync(path.join(dir, name), 'utf8')
				}));
	}
}

/** The pages of a corpus of the manifest, verified first. */
export async function corpusPages(id: string): Promise<Page[]> {
	const entry = readManifest().corpora.find((e) => e.id === id);
	if (!entry) throw new Error(`no corpus ${id} in corpora.json`);
	return pagesIn(entry, extractCorpus(id));
}
