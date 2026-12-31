/**
 * AA in both palettes (LOR-1589), measured from the `--light-*` and `--dark-*` literals
 * in `tokens.css` rather than copied into a comment: 4.5:1 for every pair of ink and
 * surface the apps are allowed to put text in, 3:1 for the non-text marks that carry a
 * meaning on their own (the focus ring, the proposed line).
 *
 * What is deliberately not asserted. `lore-line` (the dashed border of a proposal card)
 * and `line-2` (a quiet edge) measure under 3:1 on the light ground: neither is the only
 * carrier of what it says, which the dashed amber line under the words and the control's
 * own label are. A field's edge is `edge`, asserted below. `selected-strong` is an edge, so only full ink is measured
 * on it.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(fileURLToPath(new URL('../src/tokens.css', import.meta.url)), 'utf-8');

const literals = new Map(
	[...CSS.matchAll(/--((?:light|dark)-[a-z0-9-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]])
);

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(theme: 'light' | 'dark', ink: string, surface: string): number {
	const [a, b] = [ink, surface].map((name) => {
		const hex = literals.get(`${theme}-${name}`);
		if (!hex) throw new Error(`no --${theme}-${name} literal`);
		return luminance(hex);
	});
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const GROUNDS = ['paper', 'panel', 'panel-2', 'frame'];
const TINTS = ['frame-2', 'selected', 'lore-bg', 'ok-bg', 'warn-bg', 'danger-bg', 'info-bg'];

/** [inks, surfaces]: every ink is measured against every surface of its row. */
const TEXT: [string[], string[]][] = [
	[
		['ink', 'ink-2', 'muted'],
		[...GROUNDS, ...TINTS]
	],
	[['ink'], ['selected-strong']],
	[['lore'], ['paper', 'panel', 'panel-2', 'frame', 'lore-bg']],
	[['ok'], ['paper', 'panel', 'ok-bg']],
	[['warn'], ['paper', 'panel', 'warn-bg']],
	[['danger'], ['paper', 'panel', 'danger-bg']],
	[['info'], ['paper', 'panel', 'info-bg']],
	[['primary-foreground'], ['primary', 'primary-hover']],
	[['on-lore'], ['lore']],
	// LV1: the Loremaster's solid surface, and the button on it, which swaps the two.
	[['on-lore-fill'], ['lore-fill']],
	// The destructive button fill and the toast.
	[['panel'], ['danger']],
	[['paper'], ['ink']]
];

/** LV2: a kind's shape reads against every ground it stands on, and its glyph against it. The
 * session's is ink, measured as text above. */
const KINDS = ['kind-character', 'kind-place', 'kind-faction', 'kind-event', 'kind-item'];

const MARKS: [string[], string[]][] = [
	[
		['focus', 'lore'],
		['paper', 'panel', 'panel-2', 'frame']
	],
	[KINDS, ['paper', 'panel', 'panel-2', 'frame']],
	[['on-kind'], [...KINDS, 'ink']]
];

function under(table: [string[], string[]][], floor: number): string[] {
	const failures: string[] = [];
	for (const theme of ['light', 'dark'] as const)
		for (const [inks, surfaces] of table)
			for (const ink of inks)
				for (const surface of surfaces) {
					const got = ratio(theme, ink, surface);
					if (got < floor) failures.push(`${theme} ${ink} on ${surface}: ${got.toFixed(2)}`);
				}
	return failures;
}

describe('the palette clears AA in both themes', () => {
	it('reads the literals of both palettes', () => {
		expect(literals.get('light-paper')).toBe('#f0e9dd');
		expect(literals.get('dark-paper')).toBe('#14100d');
		expect(literals.size % 2).toBe(0);
	});

	it('keeps every text pair at 4.5:1 or more', () => {
		expect(under(TEXT, 4.5)).toEqual([]);
	});

	it('keeps the marks that speak alone at 3:1 or more', () => {
		expect(under(MARKS, 3)).toEqual([]);
	});
});

/** WCAG 1.4.11: a field's edge is what says where it is, on every ground it stands on. */
describe("a field's edge", () => {
	it('clears 3:1 against the surfaces and its own fill in both themes', () => {
		expect(under([[['edge'], ['paper', 'panel', 'panel-2', 'frame']]], 3)).toEqual([]);
	});
});
