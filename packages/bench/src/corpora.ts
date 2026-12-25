/**
 * The corpora kept outside the repository (`corpora.json`): where each comes from, under which
 * licence, and the digest of what it holds. Nothing reads a corpus that differs.
 *
 * A `bytes` digest is the file's own. A `contents` digest is over the archive's files, sorted,
 * each with its own sha256: a source archive GitHub builds on request can be compressed
 * differently one day while holding the same files.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { ArchiveSourceReader, DEFAULT_ARCHIVE_LIMITS } from '@canonry/import';
import { unzipSync } from 'fflate';
import { z } from 'zod';
import { dataDir, packageRoot } from './env.js';

const relativePath = z.string().regex(/^(?!\/)(?!.*\.\.)[\w./-]+$/);

const entrySchema = z
	.strictObject({
		id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
		/** The import playbook it exercises. */
		format: z.string(),
		/** Where `fetch` downloads it from. Null for one that is put there by hand. */
		url: z.url({ protocol: /^https$/ }).nullable(),
		/** Where it comes from, for a reader. */
		source: z.string().min(1),
		licence: z.string().min(1),
		digest: z.enum(['bytes', 'contents']),
		sha256: z.string().regex(/^[0-9a-f]{64}$/),
		use: z.string().min(1),
		visibility: z.enum(['public', 'private']),
		/** Under the corpora directory. */
		path: relativePath,
		/** The files a suite reads, when not all of them: paths inside the archive, under its one
		 * top directory if it has one. */
		include: z.array(relativePath).optional()
	})
	.refine((e) => e.visibility === 'public' || e.url === null, 'a private corpus has no url');
export type CorpusEntry = z.infer<typeof entrySchema>;

export const manifestSchema = z.strictObject({
	corpora: z.array(entrySchema),
	/** Formats no real export was found for. */
	gaps: z.array(z.strictObject({ format: z.string(), why: z.string() }))
});
export type Manifest = z.infer<typeof manifestSchema>;

export function readManifest(file = path.join(packageRoot, 'corpora.json')): Manifest {
	return manifestSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export function corporaRoot(env = process.env): string {
	return env.CANONRY_CORPORA ?? path.join(homedir(), 'corpora');
}

export type CorpusState = 'ok' | 'missing' | 'changed' | 'unreadable';

export interface CorpusStatus {
	entry: CorpusEntry;
	state: CorpusState;
	detail: string;
}

/**
 * The files of one corpus, checked first by opening it the way the product opens an upload, with
 * the product's limits. Anything but a zip is one file.
 */
export function corpusFiles(data: Uint8Array, fileName: string): Map<string, Uint8Array> {
	ArchiveSourceReader.openUpload(data, fileName, DEFAULT_ARCHIVE_LIMITS);
	if (!fileName.toLowerCase().endsWith('.zip')) return new Map([[fileName, data]]);
	return new Map(Object.entries(unzipSync(data)).filter(([name]) => !name.endsWith('/')));
}

export function contentsDigest(files: ReadonlyMap<string, Uint8Array>): string {
	const lines = [...files].map(
		([name, bytes]) => `${name}\0${createHash('sha256').update(bytes).digest('hex')}\n`
	);
	return createHash('sha256').update(lines.sort().join('')).digest('hex');
}

/** Whether these bytes are the corpus the manifest names. */
function verify(entry: CorpusEntry, data: Uint8Array): { state: CorpusState; detail: string } {
	let found: string;
	try {
		found =
			entry.digest === 'bytes'
				? createHash('sha256').update(data).digest('hex')
				: contentsDigest(corpusFiles(data, path.basename(entry.path)));
		if (found === entry.sha256) corpusFiles(data, path.basename(entry.path));
	} catch (error) {
		return { state: 'unreadable', detail: error instanceof Error ? error.name : 'unreadable' };
	}
	return found === entry.sha256
		? { state: 'ok', detail: '' }
		: { state: 'changed', detail: `${entry.digest} digest is ${found}, not ${entry.sha256}` };
}

function inspect(entry: CorpusEntry, root: string): CorpusStatus {
	const file = path.join(root, entry.path);
	if (!existsSync(file)) {
		const how = entry.url ? 'run `pnpm bench corpora fetch`' : `put there by hand: ${entry.source}`;
		return { entry, state: 'missing', detail: `${file} (${how})` };
	}
	const { state, detail } = verify(entry, readFileSync(file));
	return { entry, state, detail: detail === '' ? file : `${file}: ${detail}` };
}

export function checkCorpora(root = corporaRoot(), manifest = readManifest()): CorpusStatus[] {
	return manifest.corpora.map((entry) => inspect(entry, root));
}

/** A check fails on a corpus that differs or cannot be read, and on a public one that is absent. */
export function checkFailed(statuses: readonly CorpusStatus[]): boolean {
	return statuses.some(
		(s) => s.state !== 'ok' && !(s.state === 'missing' && s.entry.visibility === 'private')
	);
}

/** Downloads one file over https, refusing a redirect to anything else and an oversized answer. */
async function download(url: string): Promise<Uint8Array> {
	const response = await fetch(url);
	if (new URL(response.url || url).protocol !== 'https:') {
		throw new Error(`${url} was redirected off https`);
	}
	if (!response.ok || !response.body) throw new Error(`${url} answered ${response.status}`);
	const parts: Uint8Array[] = [];
	let size = 0;
	for await (const part of response.body) {
		size += part.byteLength;
		if (size > DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes) throw new Error(`${url} is too large`);
		parts.push(part);
	}
	return Buffer.concat(parts);
}

/** Fetches every public corpus that is not there. A file already there and different is left
 * alone and reported: it is not this command's to overwrite. */
export async function fetchCorpora(
	root = corporaRoot(),
	manifest = readManifest(),
	get: (url: string) => Promise<Uint8Array> = download
): Promise<CorpusStatus[]> {
	const out: CorpusStatus[] = [];
	for (const entry of manifest.corpora) {
		const before = inspect(entry, root);
		if (before.state !== 'missing' || entry.url === null) {
			out.push(before);
			continue;
		}
		const data = await get(entry.url);
		const { state, detail } = verify(entry, data);
		if (state !== 'ok') {
			out.push({ entry, state, detail: `${entry.url}: ${detail}; nothing was written` });
			continue;
		}
		const file = path.join(root, entry.path);
		mkdirSync(path.dirname(file), { recursive: true });
		const part = `${file}.part`;
		writeFileSync(part, data);
		renameSync(part, file);
		out.push({ entry, state, detail: file });
	}
	return out;
}

function verified(id: string): CorpusStatus {
	const entry = readManifest().corpora.find((e) => e.id === id);
	if (!entry) throw new Error(`no corpus ${id} in corpora.json`);
	const status = inspect(entry, corporaRoot());
	if (status.state !== 'ok') throw new Error(`corpus ${id} is ${status.state}: ${status.detail}`);
	return status;
}

/** The manifest digest of a corpus, after checking the file is that one. */
export function corpusDigest(id: string): string {
	return verified(id).entry.sha256;
}

/**
 * The files a suite reads of a verified corpus, on disk, unpacked once per digest and `include`
 * under `.data/`.
 * One top directory, as a source archive has, is stepped out of.
 */
export function extractCorpus(id: string): string {
	const { entry } = verified(id);
	const picked = createHash('sha256').update(JSON.stringify(entry.include ?? null));
	const target = path.join(
		dataDir,
		'corpora',
		`${entry.sha256}-${picked.digest('hex').slice(0, 8)}`
	);
	if (existsSync(target)) return target;

	const data = readFileSync(path.join(corporaRoot(), entry.path));
	let files = [...corpusFiles(data, path.basename(entry.path))];
	const top = files[0]?.[0].split('/')[0];
	if (top !== undefined && files.every(([name]) => name.startsWith(`${top}/`))) {
		files = files.map(([name, bytes]) => [name.slice(top.length + 1), bytes]);
	}
	const wanted = entry.include && new Set(entry.include);
	// Unpacked beside the target and renamed, so another run never reads half of it.
	const building = `${target}.${randomBytes(4).toString('hex')}`;
	for (const [name, bytes] of files) {
		if (wanted && !wanted.has(name)) continue;
		const out = path.join(building, name);
		mkdirSync(path.dirname(out), { recursive: true });
		writeFileSync(out, bytes);
	}
	try {
		renameSync(building, target);
	} catch {
		rmSync(building, { recursive: true, force: true });
	}
	return target;
}
