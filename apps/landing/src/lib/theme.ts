/**
 * G1 = B (docs/ux/DECISIONS.md, in the canonry product repository): dark is a
 * whole-app preference, not a table-mode skin. The product repository's web app owns
 * the canonical version of this file, plus the settings page that writes the cookie
 * for a signed-in user; this is a deliberate copy, not a shared import - this
 * repository's whole reason to exist separately is that it does not depend on the
 * product repository at all. Keeping the cookie name identical is what makes the two
 * properties agree on a visitor's palette if they ever share a parent domain, but
 * that is a nice-to-have, not a requirement this file depends on.
 *
 * `system` is a working choice here as it is in the product: the palette comes from the
 * shared `@canonry/tokens` stylesheet, whose `prefers-color-scheme` fallback paints dark
 * for a visitor who has chosen nothing on a dark OS. (The copy of `layout.css` this app
 * kept by hand had no such fallback and rendered light for `system`; LOR-1326.) The theme
 * toggle only ever writes `light` or `dark`, so a visitor who touches it gets an explicit
 * palette.
 */

export const THEME_COOKIE = 'canonry_theme';

export type ThemePreference = 'light' | 'dark' | 'system';

const THEME_PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'];

export function isThemePreference(value: string | null | undefined): value is ThemePreference {
	return value != null && (THEME_PREFERENCES as readonly string[]).includes(value);
}

/** A missing or unrecognised cookie behaves exactly like an explicit `system` choice. */
export function parseThemePreference(raw: string | null | undefined): ThemePreference {
	return isThemePreference(raw) ? raw : 'system';
}

/**
 * `light`/`dark` become the `data-theme` attribute written before first paint.
 * `system` resolves to `undefined`, meaning "no attribute at all", so nothing here
 * ever guesses at the browser's preference; CSS is left to decide once it can.
 */
export function themeAttribute(preference: ThemePreference): 'light' | 'dark' | undefined {
	return preference === 'system' ? undefined : preference;
}
