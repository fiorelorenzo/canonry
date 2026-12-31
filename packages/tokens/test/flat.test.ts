/**
 * No elevation (the redesign): nothing casts a shadow, and a surface that floats over
 * the page takes `float-edge`, a 1.5px ink border. An `inset` box-shadow is a rule drawn
 * inside a box (a sticky table header's underline), not elevation, so it stays legal.
 *
 * The three display roles of the type scale are serif (RD2), so a size from them never
 * travels without a face said out loud: `font-display` or `font-serif` for a title,
 * `font-sans` for the one other use, a figure that is scanned rather than read.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const APPS = fileURLToPath(new URL('../../../apps/', import.meta.url));

const SHADOW =
	/(?<![\w-])(?:drop-)?shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl|elevated)|-\[(?!inset)[^\]]*\])?(?![\w-[])|box-shadow:(?!\s*(?:none|inset))/;
const CLASS_SHADOW = new RegExp(
	String.raw`(?:class(?:Name)?=|['"\x60])[^'"\x60\n]*(?:${SHADOW.source})`
);
const DISPLAY =
	/(?<![\w-])(?:[\w\-[\]&:.]*:)?text-(?:figure|display|hero|page-title|head)(?![\w-])/;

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

const ALL = [...sources('web/src'), ...sources('landing/src')];

function offending(match: (line: string) => boolean): string[] {
	return ALL.flatMap((file) =>
		readFileSync(`${APPS}${file}`, 'utf-8')
			.split('\n')
			.flatMap((line, i) => (match(line) ? [`${file}:${i + 1}`] : []))
	);
}

describe('flat surfaces', () => {
	it('recognises a shadow utility and a shadow declaration, and leaves a rule alone', () => {
		for (const use of ["'shadow-elevated'", 'class="md:shadow-lg"', 'box-shadow: 0 1px 2px red;'])
			expect(CLASS_SHADOW.test(use) || /box-shadow:/.test(use), use).toBe(true);
		expect(CLASS_SHADOW.test('class="shadow-none"')).toBe(false);
		expect(CLASS_SHADOW.test('class="shadow-[inset_0_-1px_0_0_red]"')).toBe(false);
	});

	it('casts no shadow anywhere in either app', () => {
		expect(
			offending((line) => CLASS_SHADOW.test(line) || /box-shadow:(?!\s*(?:none|inset))/.test(line))
		).toEqual([]);
	});

	it('draws every display size in the serif', () => {
		expect(
			offending(
				(line) =>
					/class/.test(line) && DISPLAY.test(line) && !/font-(?:display|serif|sans)/.test(line)
			)
		).toEqual([]);
	});
});
