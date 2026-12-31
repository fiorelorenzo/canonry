/**
 * Three things the redesign's controls rely on (LOR-1592). A dashed border means
 * proposed (RD3), so it is always the Loremaster's amber: an empty state, a dropzone
 * or a placeholder that dashes its edge says something is waiting when nothing is. The
 * scrim behind a modal darkens the ground in both palettes. A field on a phone is
 * 16px, or iOS zooms the page when it takes focus.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const APPS = fileURLToPath(new URL('../../../apps/', import.meta.url));
const TOKENS = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf-8');

/** A dashed border or rule, as a utility or as a CSS declaration. */
const DASHED =
	/(?<![\w-])border(?:-[trblxy])?-dashed(?![\w-])|(?:border|outline)[\w-]*:[^;]*\bdashed\b/;
const AMBER = /border-lore(?:-line)?(?![\w-])|var\(--color-lore(?:-line)?\)/;

function sources(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(`${APPS}${dir}`, { withFileTypes: true })) {
		const rel = `${dir}/${entry.name}`;
		if (entry.isDirectory()) {
			if (entry.name !== 'paraglide') sources(rel, out);
		} else if (/\.(svelte|ts|css)$/.test(entry.name) && !/\.(test|spec)\.ts$/.test(entry.name))
			out.push(rel);
	}
	return out;
}

describe('dashed means proposed', () => {
	it('tells a neutral dashed border from an amber one', () => {
		for (const use of ['border border-dashed border-line-2', 'border-bottom: 1px dashed red;'])
			expect(DASHED.test(use) && !AMBER.test(use), use).toBe(true);
		for (const use of [
			'border-dashed border-lore-line',
			'border-left: 3px dashed var(--color-lore);'
		])
			expect(DASHED.test(use) && AMBER.test(use), use).toBe(true);
	});

	it('finds no neutral dashed border in either app', () => {
		const neutral = [...sources('web/src'), ...sources('landing/src')].flatMap((file) =>
			readFileSync(`${APPS}${file}`, 'utf-8')
				.split('\n')
				.flatMap((line, i) => (DASHED.test(line) && !AMBER.test(line) ? [`${file}:${i + 1}`] : []))
		);
		expect(neutral).toEqual([]);
	});
});

/** Relative luminance of an opaque sRGB colour. */
function luminance([r, g, b]: number[]): number {
	const channel = (v: number) =>
		v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
	return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

describe('the scrim', () => {
	it.each(['light', 'dark'])('darkens the %s ground', (theme) => {
		const paper = TOKENS.match(new RegExp(`--${theme}-paper: #([0-9a-f]{6});`))![1];
		const ground = [0, 2, 4].map((i) => parseInt(paper.slice(i, i + 2), 16));
		const [, r, g, b, alpha] = TOKENS.match(
			new RegExp(`--${theme}-scrim: rgb\\((\\d+) (\\d+) (\\d+) / ([\\d.]+)\\);`)
		)!.map(Number);
		const covered = [r, g, b].map((v, i) => v * alpha + ground[i] * (1 - alpha));
		expect(luminance(covered)).toBeLessThan(luminance(ground) * 0.7);
	});
});

describe('fields on a phone', () => {
	it('sets them to 16px outside any layer, so no size utility can shrink them', () => {
		const rule = TOKENS.match(
			/^@media \(max-width: 45rem\), \(pointer: coarse\) \{\n\tinput:not\([^)]*\),\n\tselect,\n\ttextarea:not\(\.text-prose, \.text-entry\) \{\n\t\tfont-size: 1rem;/m
		);
		expect(rule).not.toBeNull();
	});
});
