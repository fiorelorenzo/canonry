import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	checkCorpora,
	checkFailed,
	contentsDigest,
	corpusFiles,
	fetchCorpora,
	readManifest,
	type Manifest
} from './corpora.js';
import { WORLDS } from './worlds.js';

const files = { 'repo/a.md': strToU8('# A'.repeat(100)), 'repo/b.md': strToU8('# B') };
const zip = zipSync(files);

const manifest = (over: Partial<Manifest['corpora'][number]> = {}): Manifest => ({
	gaps: [],
	corpora: [
		{
			id: 'one',
			format: 'generic',
			url: 'https://example.invalid/one.zip',
			source: 'a test',
			licence: 'CC0',
			digest: 'contents',
			sha256: contentsDigest(corpusFiles(zip, 'export.zip')),
			use: 'test',
			visibility: 'public',
			path: 'one/export.zip',
			...over
		}
	]
});

let root: string;
beforeEach(() => (root = mkdtempSync(path.join(tmpdir(), 'bench-corpora-'))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

function put(data: Uint8Array) {
	mkdirSync(path.join(root, 'one'), { recursive: true });
	writeFileSync(path.join(root, 'one/export.zip'), data);
}

describe('corpora', () => {
	it('accepts the same files compressed another way, and refuses a changed one', () => {
		put(zipSync(files, { level: 0 }));
		expect(checkCorpora(root, manifest())[0]!.state).toBe('ok');
		put(zipSync({ ...files, 'repo/b.md': strToU8('# C') }));
		const changed = checkCorpora(root, manifest());
		expect(changed[0]!.state).toBe('changed');
		expect(checkFailed(changed)).toBe(true);
	});

	it('holds a bytes digest to the exact file', () => {
		const exact = manifest({
			digest: 'bytes',
			sha256: createHash('sha256').update(zip).digest('hex')
		});
		put(zipSync(files, { level: 0 }));
		expect(checkCorpora(root, exact)[0]!.state).toBe('changed');
	});

	it('fetches what is missing, and writes nothing that does not match', async () => {
		const wrong = await fetchCorpora(root, manifest(), async () =>
			zipSync({ 'repo/a.md': strToU8('other') })
		);
		expect(wrong[0]!.state).toBe('changed');
		expect(existsSync(path.join(root, 'one/export.zip'))).toBe(false);
		const right = await fetchCorpora(root, manifest(), async () => zip);
		expect(right[0]!.state).toBe('ok');
		expect(existsSync(path.join(root, 'one/export.zip'))).toBe(true);
	});

	it('does not fail a check for a private corpus that is not there', () => {
		const hidden = manifest({ url: null, visibility: 'private' });
		expect(checkFailed(checkCorpora(root, hidden))).toBe(false);
		expect(checkFailed(checkCorpora(root, manifest()))).toBe(true);
	});

	it('names, for every world read from a private corpus, a private world', () => {
		const corpora = new Map(readManifest().corpora.map((c) => [c.id, c.visibility]));
		for (const world of WORLDS) {
			for (const id of world.corpora) {
				expect(corpora.has(id)).toBe(true);
				if (corpora.get(id) === 'private') expect(world.private).toBe(true);
			}
		}
	});
});
