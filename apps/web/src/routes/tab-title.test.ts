/** LOR-2266: every browser tab says page, world, Canonry, through `tabTitle`. */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tabTitle } from '#lib/tab-title.ts';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function sources(dir = '', out: string[] = []): string[] {
	for (const entry of readdirSync(`${SRC}${dir}`, { withFileTypes: true })) {
		const rel = `${dir}${entry.name}`;
		if (entry.isDirectory()) sources(`${rel}/`, out);
		// The dev galleries are not pages of the product.
		else if (entry.name.endsWith('.svelte') && !rel.startsWith('routes/dev/')) out.push(rel);
	}
	return out;
}

describe('tab titles', () => {
	it('join the page, the world and Canonry', () => {
		expect(tabTitle('Map', 'Valdoria')).toBe('Map · Valdoria · Canonry');
		expect(tabTitle(null)).toBe('Canonry');
	});

	it('are written through tabTitle on every page', () => {
		const titles = sources().flatMap((file) =>
			[...readFileSync(`${SRC}${file}`, 'utf-8').matchAll(/<title>([\s\S]*?)<\/title>/g)].map(
				(match) => ({ file, title: match[1]!.trim() })
			)
		);
		expect(titles.length).toBeGreaterThan(40);
		// The players' front page is the one address sent around, titled with the campaign's name
		// alone (LOR-2273).
		expect(
			titles.filter(({ title }) => !title.startsWith('{tabTitle(')).map(({ title }) => title)
		).toEqual(['{data.universe.name}']);
	});
});
