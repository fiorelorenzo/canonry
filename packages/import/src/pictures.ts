/**
 * The pictures of an upload (SPEC.md §6.1, LOR-2259). Code finds them and no model: which files
 * are pictures, which of them a page shows, which entry of the page one belongs to, and why one
 * is not kept. A picture is never dropped without a reason the import's result can say.
 */
import type { SourceReader } from './sources.js';

/** Every file that is a picture to the person who made it, the kinds we cannot store included:
 * those are named, not overlooked. */
const PICTURE = /\.(?:png|jpe?g|webp|gif|svg|bmp|tiff?|heic|avif)$/i;
export const isPicturePath = (path: string): boolean => PICTURE.test(path);

/** Why a picture of the upload is on no card. */
export type PictureWhy =
	/** A format we do not store. */
	| 'format'
	| 'too_large'
	| 'damaged'
	/** A page shows it and the upload does not hold it. */
	| 'missing'
	/** A page shows it from a web address. */
	| 'web'
	/** Its page made no entry. */
	| 'no_entry'
	/** Its page made several entries and none is the one it shows. */
	| 'unclear'
	/** The entry it belongs to is in the world already and its page proposes nothing for it. */
	| 'entry_exists'
	/** No page shows it. */
	| 'unshown'
	/** Its page was not read. */
	| 'not_read'
	| 'rules_page'
	/** Inside a PDF, which is read for its words. */
	| 'in_pdf';

export interface PictureDrop {
	path: string;
	why: PictureWhy;
}

/** A file of the upload that is neither a page nor a picture. */
export interface SkippedFile {
	path: string;
	why: 'empty' | 'unreadable';
}

export interface UploadInventory {
	/** The picture files, those held inside a Word document included. */
	pictures: string[];
	skipped: SkippedFile[];
	/** Pictures that are inside a document we cannot take them out of. */
	inside: PictureDrop[];
}

/** A dotted segment is an application's own bookkeeping, and `__MACOSX` is macOS's. */
const isBookkeeping = (path: string) =>
	path.split('/').some((segment) => segment.startsWith('.') || segment === '__MACOSX');

/**
 * What the upload holds beside the pages a playbook reads: its pictures, and the other files it
 * leaves alone, each with why.
 */
export async function uploadInventory(
	reader: SourceReader,
	playbookId: string,
	documents: readonly { sourcePath: string }[]
): Promise<UploadInventory> {
	const pages = new Set(documents.map((document) => document.sourcePath));
	const pictures: string[] = [];
	const skipped: SkippedFile[] = [];
	const inside: PictureDrop[] = [];
	const folders = [''];
	for (let at = 0; at < folders.length; at += 1) {
		for (const entry of await reader.list(folders[at]!)) {
			if (isBookkeeping(entry.path)) continue;
			if (entry.kind === 'directory') {
				folders.push(entry.path);
			} else if (isPicturePath(entry.path)) {
				pictures.push(entry.path);
			} else if (!pages.has(entry.path)) {
				// A World Anvil article is its `json/` record and its `html/` page: one thing.
				if (playbookId === 'world-anvil' && /^html\//i.test(entry.path)) continue;
				// What OneNote keeps beside a page to show it.
				if (playbookId === 'onenote' && /_files\//.test(entry.path)) continue;
				skipped.push({ path: entry.path, why: entry.sizeBytes === 0 ? 'empty' : 'unreadable' });
			}
		}
	}
	for (const { sourcePath } of documents) {
		if (!/\.(?:docx|pdf)$/i.test(sourcePath) || !reader.picturesInside) continue;
		const found = await reader.picturesInside(sourcePath);
		pictures.push(...found.files);
		if (found.unkept) inside.push({ path: sourcePath, why: 'in_pdf' });
	}
	return { pictures: pictures.sort(), skipped, inside };
}

/** A picture a page shows: what it says of it, and the file that is. */
export interface PictureRef {
	/** The file in the upload, or what the page wrote when there is none. */
	path: string;
	why?: 'missing' | 'web';
	/** Every place the page shows it is one players do not read. */
	hidden: boolean;
}

/** Bounded runs and no two neighbours that take the same characters: an upload is read on the
 * web process's one thread (LOR-2093). */
const WIKI_EMBED = /!\[\[([^\]\n|#]{1,400})(?:[|#][^\]\n]{0,200})?\]\]/g;
const MARKDOWN_IMAGE = /!\[[^[\]\n]{0,400}\]\(([^()\n]{1,600})\)/g;
const HTML_IMAGE =
	/<img\b[^<>]{0,2000}?\bsrc\s*=\s*(?:"([^"<>\n]{1,2000})"|'([^'<>\n]{1,2000})')/gi;
/** A path a JSON record holds, which counts only when the upload has that file. */
const QUOTED_PICTURE = /"([^"\\\n]{1,400}\.(?:png|jpe?g|webp|gif))"/gi;

/** The targets a page's text shows as pictures, as written. */
function writtenTargets(path: string, content: string): string[] {
	const targets: string[] = [];
	if (/\.json$/i.test(path)) {
		for (const match of content.matchAll(QUOTED_PICTURE)) targets.push(match[1]!);
	}
	for (const match of content.matchAll(WIKI_EMBED)) {
		// `![[Another note]]` is a transclusion, not a picture.
		if (isPicturePath(match[1]!.trim())) targets.push(match[1]!.trim());
	}
	for (const match of content.matchAll(MARKDOWN_IMAGE)) {
		// `![alt](<my map.png> "title")`.
		const target = match[1]!
			.replace(/\s+"[^"]*"\s*$/, '')
			.trim()
			.replace(/^<|>$/g, '');
		if (target) targets.push(target);
	}
	for (const match of content.matchAll(HTML_IMAGE)) targets.push((match[1] ?? match[2])!.trim());
	return targets;
}

export interface PictureFiles {
	byPath: ReadonlyMap<string, string>;
	/** By file name alone, which is how Obsidian resolves an embed. */
	byName: ReadonlyMap<string, string>;
}

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export function pictureFiles(pictures: readonly string[]): PictureFiles {
	const byPath = new Map<string, string>();
	const byName = new Map<string, string>();
	// The shortest path wins a name, as in Obsidian.
	for (const path of [...pictures].sort((a, b) => a.length - b.length)) {
		byPath.set(path.toLowerCase(), path);
		const name = baseName(path).toLowerCase();
		if (!byName.has(name)) byName.set(name, path);
	}
	return { byPath, byName };
}

const decoded = (target: string) => {
	try {
		return decodeURIComponent(target);
	} catch {
		return target;
	}
};

/** `relative` read from the folder of `page`; null when it climbs out of the upload. */
function joined(page: string, relative: string): string | null {
	const segments = page.split('/').slice(0, -1);
	for (const segment of relative.split('/')) {
		if (segment === '..') {
			if (segments.pop() === undefined) return null;
		} else if (segment !== '.' && segment !== '') segments.push(segment);
	}
	return segments.join('/');
}

/** The file a page means by `target`: beside it, from the root, or by name anywhere. */
function resolveTarget(
	page: string,
	target: string,
	files: PictureFiles
): { path: string; why?: 'missing' | 'web' } {
	if (/^(?:[a-z][a-z0-9+.-]+:|\/\/)/i.test(target)) {
		// A picture written inside the page itself has no name to give.
		return { path: target.startsWith('data:') ? 'data:' : target, why: 'web' };
	}
	const written = decoded(target).replace(/\\/g, '/');
	const beside = joined(page, written);
	const found =
		(beside === null ? undefined : files.byPath.get(beside.toLowerCase())) ??
		files.byPath.get(written.replace(/^(?:\.\/|\/)+/, '').toLowerCase()) ??
		files.byName.get(baseName(written).toLowerCase());
	return found ? { path: found } : { path: written, why: 'missing' };
}

/**
 * The pictures a page shows, each once, in the order it shows them. `open` is the page without
 * what it keeps from players (`splitHidden`), and `own` names the picture its source gives the
 * page's entry (a Kanka record's).
 */
export function picturesShown(input: {
	path: string;
	content: string;
	open: string;
	files: PictureFiles;
	own?: string | null | undefined;
}): PictureRef[] {
	const found = new Map<string, PictureRef>();
	const openTargets = new Set(writtenTargets(input.path, input.open));
	const json = /\.json$/i.test(input.path);
	const add = (target: string, hidden: boolean) => {
		const resolved = resolveTarget(input.path, target, input.files);
		// A record's string that names no file of the upload is no picture of it.
		if (json && resolved.why === 'missing') return;
		const before = found.get(resolved.path);
		if (before) before.hidden &&= hidden;
		else found.set(resolved.path, { ...resolved, hidden });
	};
	if (input.own) add(input.own, false);
	for (const target of writtenTargets(input.path, input.content)) {
		add(target, !openTargets.has(target));
	}
	return [...found.values()];
}

const words = (name: string) =>
	name
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

/**
 * Which of a page's entries a picture belongs to: the one its file is named after, else the one
 * the page is named after, else the only one. Null when none of these says.
 */
export function pictureOwner(
	path: string,
	entries: readonly { names: readonly string[]; ofPage: boolean }[]
): number | null {
	const stem = words(baseName(path).replace(/\.[^.]*$/, ''));
	const named = entries.findIndex((entry) => entry.names.some((name) => words(name) === stem));
	if (named !== -1) return named;
	const ofPage = entries.findIndex((entry) => entry.ofPage);
	if (ofPage !== -1) return ofPage;
	return entries.length === 1 ? 0 : null;
}
