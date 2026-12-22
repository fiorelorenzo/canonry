/**
 * LOR-1326: the landing hand-copied `layout.css` from apps/web and the copies drifted
 * (a stale `--font-sans`, no `prefers-color-scheme` fallback, a `dark:` variant that
 * named one of its two conditions, no reduced-motion rule). This package is the cure, and
 * these assertions are what stops the next app from quietly growing a copy again.
 *
 * Two things a stylesheet cannot guarantee by itself, both read off the files rather than
 * listed here, so an app that starts depending on the package is held to them without
 * anybody editing this file:
 *
 * 1. **The face is served.** `tokens.css` names `/fonts/*.woff2` by absolute URL
 *    (V10), because apps/web preloads that exact path and a hashed asset URL would make
 *    the preload a wasted fetch. A consumer therefore has to carry the files in its own
 *    `static/fonts`, and a second copy that drifted from the first would be a different
 *    face on the two properties, which is the defect this card exists to remove. The
 *    copies are held byte for byte equal to apps/web's, the one the product ships.
 * 2. **The palette is not restated.** A consumer's own stylesheet imports the package and
 *    declares no colour, no palette literal and no hex. The one place a hex may live is
 *    the `--light-*` / `--dark-*` block in `tokens.css` (I9 = C).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const TOKENS_CSS = readFileSync(`${ROOT}packages/tokens/src/tokens.css`, 'utf-8');
const STRIP_COMMENTS = /\/\*[\s\S]*?\*\//g;

const FONT_FILES = [
	'literata-variable.woff2',
	'literata-italic-variable.woff2',
	'OFL.txt',
	'inter-variable.woff2',
	'inter-italic-variable.woff2',
	'OFL-inter.txt'
];
const IMPORT = '@import "@canonry/tokens/tokens.css"';

/** Every app whose package.json depends on this package, found rather than listed. */
const consumers = readdirSync(`${ROOT}apps`)
	.filter((app) => existsSync(`${ROOT}apps/${app}/package.json`))
	.filter((app) => {
		const manifest = JSON.parse(readFileSync(`${ROOT}apps/${app}/package.json`, 'utf-8')) as {
			dependencies?: Record<string, string>;
			devDependencies?: Record<string, string>;
		};
		return '@canonry/tokens' in { ...manifest.dependencies, ...manifest.devDependencies };
	});

describe('the apps that import the tokens', () => {
	it('are found, and are both apps', () => {
		// A broken walk would make every per-consumer assertion below vacuous.
		expect(consumers).toEqual(['landing', 'web']);
	});

	it('name the fonts the stylesheet names, and nothing else', () => {
		const urls = [...TOKENS_CSS.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]);
		expect(urls.sort()).toEqual([
			'/fonts/inter-italic-variable.woff2',
			'/fonts/inter-variable.woff2',
			'/fonts/literata-italic-variable.woff2',
			'/fonts/literata-variable.woff2'
		]);
	});

	for (const app of consumers) {
		describe(`apps/${app}`, () => {
			it('serves Literata, Inter and their licences byte for byte as apps/web does', () => {
				for (const file of FONT_FILES) {
					const path = `${ROOT}apps/${app}/static/fonts/${file}`;
					expect(existsSync(path), `${path} exists`).toBe(true);
					const same = readFileSync(path).equals(
						readFileSync(`${ROOT}apps/web/static/fonts/${file}`)
					);
					expect(same, `${file} in ${app} differs from apps/web's`).toBe(true);
				}
			});

			it('imports the package from its own layout.css and restates none of it', () => {
				const raw = readFileSync(`${ROOT}apps/${app}/src/routes/layout.css`, 'utf-8');
				const css = raw.replace(STRIP_COMMENTS, ' ').replaceAll("'", '"');
				expect(css).toContain(IMPORT);
				// Not a palette, not a literal, not a second dark wiring.
				expect(css.match(/#[0-9a-f]{3,8}\b/gi) ?? [], 'a hex literal').toEqual([]);
				expect(css.match(/--(?:light|dark)-[a-z0-9-]+\s*:/g) ?? [], 'palette literal').toEqual([]);
				expect(css.match(/--color-[a-z0-9-]+\s*:/g) ?? [], 'colour token').toEqual([]);
				expect(css).not.toMatch(/prefers-color-scheme/);
				expect(css).not.toMatch(/@custom-variant\s+dark/);
				expect(css).not.toMatch(/@font-face/);
			});
		});
	}
});
