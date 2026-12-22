/**
 * Round seventeen V3 = B (#495, docs/design/DECISIONS.md): a type scale named by role
 * rather than by size, "because that is the only thing that stops the next arbitrary
 * value". #509 shipped the five tokens and migrated the sixty-six arbitrary bracket
 * sizes, which is the part it verified. It never touched Tailwind's default scale, so
 * the tokens existed and 651 sites across 143 files went on drawing type off
 * `text-xs`/`text-sm`/`text-base`/`text-lg`/`text-xl`/`text-2xl`, and
 * `--text-page-title`, the one token #509's own table said was replacing
 * `PageHeader`'s `h1`, had zero uses (#621).
 *
 * This is the guard that stops it drifting a third time, and it is the same shape as
 * `page-header-offset.test.ts`'s width guard for the same reason: the invariant is
 * "which class is spelled where", which is a fact about the source rather than about a
 * rendered browser, and this repo's `pnpm --filter web test` is vitest only.
 *
 * The rule it enforces: a default Tailwind text size in `apps/web/src` is either
 * migrated to a role token or listed below with a reason. `ALLOWED` is an exact
 * multiset, not a floor, so it fails in both directions - a new `text-sm` fails, and a
 * listed one that has since been migrated fails too, which is what keeps the list from
 * rotting into a set of stale excuses.
 *
 * RD2 (LOR-1589) set the sizes and added the roles the older list had no name for: a
 * second prose heading level (`head` over `title`), a display figure (`head`, in the
 * sans) and the landing's hero. What is left below is prose that names a default
 * utility without drawing it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { badgeVariants } from '#lib/components/ui/badge/badge.svelte';
import { TYPE_SCALE, cn } from '#lib/utils/cn.ts';

/** Tailwind's whole default `text-*` size namespace, including the sizes this app has
 * never used, so adopting `text-3xl` tomorrow is a failure rather than a gap. */
const DEFAULT_SIZES = [
	'xs',
	'sm',
	'base',
	'lg',
	'xl',
	'2xl',
	'3xl',
	'4xl',
	'5xl',
	'6xl',
	'7xl',
	'8xl',
	'9xl'
] as const;

/** A utility, with any variant prefixes it carries (`md:`, `file:`, `focus:`,
 * `[&_h2]:`). The lookbehind is what keeps `max-w-xs` and `max-w-sm` out: those are
 * container widths and none of this is about them. */
const DEFAULT_SIZE = new RegExp(
	String.raw`(?<![\w-])(?:[A-Za-z0-9_\-[\]&:.]+:)*text-(${DEFAULT_SIZES.join('|')})(?![\w-])`,
	'g'
);

/**
 * Every remaining default size, with the reason it is not a role token. `count` is per
 * file and per utility, because three of these files carry the same utility on separate
 * lines and a count is the cheapest way to say "these three and no fourth".
 */
const ALLOWED: { file: string; util: string; count: number; reason: string }[] = [
	// Named in prose, never drawn. `found()` reads raw source rather than stripping
	// comments, for the reason its own doc comment gives, so a doc comment that names a
	// default utility lands here. Each of these three is a record of a measurement, and
	// rewriting the class name inside it would make the record say something that was
	// never measured.
	{
		file: 'lib/utils/cn.ts',
		util: 'text-xs',
		count: 1,
		reason: 'prose: why tailwind-merge kept text-xs but silently dropped text-meta'
	},
	{
		file: 'lib/utils/cn.ts',
		util: 'text-sm',
		count: 1,
		reason: 'prose: the same paragraph, on what a second font size in one list conflicts with'
	},
	{
		file: 'routes/onboarding/+page.svelte',
		util: 'text-sm',
		count: 1,
		reason: 'prose: the deleted sm:grid-cols-3 card grid, whose problem was 14px in three columns'
	}
];

const SRC = fileURLToPath(new URL('..', import.meta.url));
/** The shared token stylesheet, resolved the way the app's own CSS resolves it. */
const TOKENS_CSS = createRequire(import.meta.url).resolve('@canonry/tokens/tokens.css');

/** Every `.svelte`/`.ts` file under `apps/web/src`, relative to it. `.ts` is in scope
 * because `lib/i18n/{en,it}.ts` carry class attributes inside translated HTML strings,
 * and eleven `<code class="text-xs">` in each of them were part of this drift. */
function sources(dir = '', out: string[] = []): string[] {
	for (const entry of readdirSync(`${SRC}${dir}`, { withFileTypes: true })) {
		const rel = `${dir}${entry.name}`;
		if (entry.isDirectory()) sources(`${rel}/`, out);
		else if (/\.(svelte|ts)$/.test(entry.name)) out.push(rel);
	}
	return out;
}

/** This file spells every default utility, in the regex and in the prose. Nothing else
 * may, outside `ALLOWED`. */
const SELF = 'routes/type-scale.test.ts';
const ALL = sources().filter((f) => f !== SELF);

/**
 * `file\tutil` -> count, over the raw source of the whole app.
 *
 * Raw on purpose, and this was the second attempt. `page-header-offset.test.ts` strips
 * comments before matching, so that a doc comment naming a class is not mistaken for a
 * component drawing it, and copying that here was wrong: regex comment-stripping is not
 * safe on this codebase. Several doc comments contain the route glob `/p/**`, whose
 * `/*` opens a block comment that then closes at the next real terminator and swallows
 * the markup in between, which is how `EntryProseWithSecrets`'s whole prose class list
 * disappeared from this guard. Measured across `apps/web/src`, stripping block comments
 * loses a real `class=` attribute in 6 files, and stripping line comments first to
 * defuse those globs loses one in 11.
 *
 * So nothing is stripped and the few files that name a default utility in prose are
 * listed in `ALLOWED` like anything else. That trades three allowlist entries for the
 * property that actually matters: this guard can over-report, and it can never silently
 * miss a component that draws off the default scale.
 */
function found(): Map<string, number> {
	const out = new Map<string, number>();
	for (const file of ALL) {
		const source = readFileSync(`${SRC}${file}`, 'utf-8');
		for (const match of source.matchAll(DEFAULT_SIZE)) {
			const key = `${file}\ttext-${match[1]}`;
			out.set(key, (out.get(key) ?? 0) + 1);
		}
	}
	return out;
}

describe('the type scale is spelled in role tokens, or listed with a reason (V3 = B, #495, #621)', () => {
	it('finds the app it is walking', () => {
		// A broken walk would make every assertion below pass by finding nothing.
		expect(ALL.length).toBeGreaterThan(200);
		expect(ALL).toContain('lib/components/ui/page/page-width.ts');
		expect(ALL).toContain('lib/i18n/en.ts');
	});

	it('the guard itself matches a utility, a variant-prefixed one, and no container width', () => {
		const hit = (s: string) => [...s.matchAll(DEFAULT_SIZE)].map((m) => m[0]);
		expect(hit('class="text-sm text-ink"')).toEqual(['text-sm']);
		expect(hit('class="md:text-sm file:text-base [&_h2]:text-xl"')).toEqual([
			'md:text-sm',
			'file:text-base',
			'[&_h2]:text-xl'
		]);
		expect(hit('class="max-w-xs max-w-sm max-w-2xl text-meta"')).toEqual([]);
	});

	it('uses no default Tailwind text size outside the allowlist', () => {
		const rows = (entries: Iterable<[string, number]>) =>
			[...entries]
				.map(([key, n]) => `${key.replace('\t', ' ')} x${n}`)
				.sort()
				.join('\n');
		const expected = ALLOWED.map((a) => [`${a.file}\t${a.util}`, a.count] as [string, number]);
		expect(rows(found())).toBe(rows(expected));
	});

	it('gives every allowlist entry a reason', () => {
		for (const entry of ALLOWED) {
			expect(entry.reason.length, `${entry.file} ${entry.util}`).toBeGreaterThan(20);
			expect(entry.count).toBeGreaterThan(0);
		}
	});

	// The band's own path is derived from the walk rather than written out, because
	// `page-header-offset.test.ts` guards that only `page.svelte` and the gallery name
	// it, and a string in this file's code counts.
	it('--text-page-title has a consumer, which is what #621 was opened about', () => {
		const band = ALL.find((f) => f.endsWith('page-band.svelte'));
		expect(band).toBeDefined();
		const src = readFileSync(`${SRC}${band}`, 'utf-8');
		// #728: the title element is a `<svelte:element>` now, not a literal `<h1>`, because
		// `dev/ui` renders the band inside itself and needed a deeper level (page-band.svelte
		// says why). What #621 is about is unchanged: the token has to sit on whatever
		// heading the band resolves to, so this matches the element rather than the tag.
		expect(src).toMatch(/this=\{`h\$\{headingLevel\}`\}[^>]*class="font-display text-page-title/);
		// And the default has to stay 1, or every real route silently loses its `<h1>`.
		expect(src).toMatch(/headingLevel = 1\b/);
		const consumers = ALL.filter((f) =>
			/\btext-page-title\b/.test(readFileSync(`${SRC}${f}`, 'utf-8'))
		);
		expect(consumers).toContain(band);
	});
});

/**
 * The other half of "the scale is applied", and the half that had been quietly false
 * since #509. Spelling `text-meta` on an element is not enough: `cn` and
 * `tailwind-variants` both run the class list through tailwind-merge, whose `text-*`
 * heuristic reads an unrecognised suffix as a COLOUR, so a role token and a colour on
 * one element are treated as one conflict and the token is deleted. `EntryTable`'s
 * `<th>` and every `Badge` in the app rendered at their inherited size for exactly that
 * reason, measured at 16px against a token that says 12px, and it hid behind the fact
 * that `text-xs` (a suffix tailwind-merge does know) used to survive the same merge.
 *
 * So these assert the wiring rather than the spelling: the list `cn.ts` declares is the
 * list `@theme` defines, and a token really does survive a merge beside a colour.
 */
describe('the scale survives tailwind-merge (#621)', () => {
	it('cn.ts declares exactly the --text-* tokens tokens.css defines', () => {
		const theme = readFileSync(TOKENS_CSS, 'utf-8');
		const declared = [...theme.matchAll(/^\s*--text-([\w-]+):/gm)]
			.map((m) => m[1])
			.filter((name) => !/--(line-height|letter-spacing|font-weight)$/.test(name));
		expect([...TYPE_SCALE].sort()).toEqual([...new Set(declared)].sort());
	});

	it('keeps a role token next to a text colour, and lets two tokens conflict', () => {
		expect(cn('text-meta font-semibold text-muted uppercase').split(' ')).toContain('text-meta');
		expect(cn('text-meta', 'text-ink').split(' ')).toContain('text-meta');
		// Two sizes on one element is a real conflict, and the later one has to win
		// rather than both surviving for CSS order to decide.
		expect(cn('text-sm', 'text-body')).toBe('text-body');
		expect(cn('text-title', 'text-body')).toBe('text-body');
		// A colour is still just a colour.
		expect(cn('text-ink', 'text-muted')).toBe('text-muted');
	});

	it('Badge keeps its --text-meta through tailwind-variants', () => {
		// tailwind-variants holds its own tailwind-merge instance, so this is a separate
		// wiring from `cn` and was separately broken.
		expect(badgeVariants({ variant: 'secondary' }).split(' ')).toContain('text-meta');
		expect(badgeVariants({ variant: 'default' }).split(' ')).toContain('text-meta');
	});
});
