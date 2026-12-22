/**
 * LOR-1602: the pages a player or a stranger reads carry nothing of the Loremaster's, neither
 * its face nor the mark that wears its amber, nor anything the GM's side draws. The hue guard
 * in `@canonry/tokens` covers the colour; this covers what would bring it in.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));

const FILES = [
	...svelteFiles('routes/p'),
	...svelteFiles('routes/u'),
	...svelteFiles('lib/components/players').filter((file) =>
		/\/(Public[^/]*|GapNotice)\.svelte$/.test(file)
	)
];

function svelteFiles(dir: string): string[] {
	return readdirSync(SRC + dir, { recursive: true, encoding: 'utf-8' })
		.filter((file) => file.endsWith('.svelte'))
		.map((file) => `${dir}/${file}`);
}

const COPILOT_SIDE = /from '#lib\/components\/(brand|loremaster|copilot|ai|proposals|audit)\//;

describe('the public pages bring in nothing of the Loremaster', () => {
	it('walks the wiki, the profile and their components', () => {
		expect(FILES).toContain('routes/p/[universe]/+layout.svelte');
		expect(FILES).toContain('routes/u/[handle]/+page.svelte');
		expect(FILES).toContain('lib/components/players/PublicShell.svelte');
	});

	it('imports no face, mark or proposal from any of them', () => {
		expect(FILES.filter((file) => COPILOT_SIDE.test(readFileSync(SRC + file, 'utf-8')))).toEqual(
			[]
		);
	});
});
