import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { variables } from './env.ts';

/**
 * SvelteKit 3 only exposes the variables `src/env.ts` declares, and
 * `#lib/server/runtime-env.ts` hands the helpers exactly that set. A read of anything else
 * is not an error: it is `undefined` in production, so a feature quietly looks unconfigured.
 * This scans the source that reads from that record (this app, plus the packages whose
 * `read*(env)` helpers it is passed to) and names every variable that is read but not
 * declared.
 */
const WEB_SRC = path.resolve(import.meta.dirname);
const PACKAGES = path.resolve(import.meta.dirname, '..', '..', '..', 'packages');
const SCANNED_PACKAGES = ['ai', 'import', 'media', 'vector'];

/** Read straight from `process.env` by code that never receives the runtime record. */
const PROCESS_ENV_ONLY = [
	/^ELEVENLABS_API_KEY$/,
	/^MEDIA_CONCURRENCY_/,
	/^CANONRY_AUDIT_PAIR_CENSUS$/,
	/^CANONRY_SEED_FORCE$/,
	/^TEST_/,
	/^VITEST$/
];

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			return entry.name === 'node_modules' || entry.name === 'dist' ? [] : sourceFiles(full);
		}
		const isSource = /\.(ts|svelte)$/.test(entry.name) && !/\.(test|spec)\.ts$/.test(entry.name);
		return isSource && full !== path.join(WEB_SRC, 'env.ts') ? [full] : [];
	});
}

/** `env.NAME`, `requireEnv(env, 'NAME')` and the `idVar`/`secretVar: 'NAME'` social-provider table. */
const READ =
	/(?<![.\w])env\.([A-Z][A-Z0-9_]+)\b|requireEnv\(\s*env,\s*'([A-Z][A-Z0-9_]+)'|\b(?:idVar|secretVar):\s*'([A-Z][A-Z0-9_]+)'/g;

describe('src/env.ts', () => {
	it('declares every variable the runtime env record is read for', () => {
		const declared = new Set(Object.keys(variables));
		const missing = new Map<string, string>();
		const roots = [WEB_SRC, ...SCANNED_PACKAGES.map((name) => path.join(PACKAGES, name, 'src'))];
		for (const file of roots.flatMap(sourceFiles)) {
			for (const match of readFileSync(file, 'utf8').matchAll(READ)) {
				const name = match[1] ?? match[2] ?? match[3];
				if (declared.has(name) || PROCESS_ENV_ONLY.some((re) => re.test(name))) continue;
				missing.set(name, path.relative(WEB_SRC, file));
			}
		}
		expect(
			[...missing].map(([name, file]) => `${name} (read in ${file})`),
			'read through the runtime env but not declared in src/env.ts'
		).toEqual([]);
	});
});
