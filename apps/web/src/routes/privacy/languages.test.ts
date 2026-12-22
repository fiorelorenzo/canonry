/**
 * The privacy page is written twice (LOR-1607): a section or a paragraph added in one
 * language and not in the other would leave half the readers without a claim the product
 * makes to the rest.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) =>
	readFileSync(new URL(path, import.meta.url), 'utf-8')
		.replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '')
		.trim();

const shape = (markup: string) => [...markup.matchAll(/<(h2|p)[\s>]/g)].map((match) => match[1]);

describe('the privacy page in both languages', () => {
	it('has the same headings and paragraphs in the same order', () => {
		const english = shape(read('./+page.svelte'));
		expect(english.length).toBeGreaterThan(20);
		expect(shape(read('../../lib/components/docs/PrivacyIt.svelte'))).toEqual(english);
	});
});
