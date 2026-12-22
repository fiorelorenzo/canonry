/**
 * LOR-1252: the guide to connecting an assistant is written twice and states this deployment's own
 * address and limits.
 */
import { describe, expect, it } from 'vitest';
import { ASSISTANT_SOURCES_READ_ON } from './assistantGuide.ts';
import { assistantGuide } from './guidesFor.ts';

const FACTS = { address: 'https://canonry.example/mcp', calls: 61, proposals: 19 };

/** What a section is made of, without its words. */
const shape = (locale: 'en' | 'it') =>
	assistantGuide(locale, FACTS).sections.map((section) =>
		section.blocks.map((block) =>
			block.kind === 'list' ? `${block.kind}:${block.items.length}` : block.kind
		)
	);

describe('the guide to connecting an assistant', () => {
	it('says the same things in the same places in both languages', () => {
		expect(shape('it')).toEqual(shape('en'));
	});

	it('gives the address and limits of this deployment', () => {
		for (const locale of ['en', 'it'] as const) {
			const written = JSON.stringify(assistantGuide(locale, FACTS));
			expect(written).toContain(FACTS.address);
			expect(written).toContain('61');
			expect(written).toContain('19');
		}
	});

	it('dates the pages it was read from where the reader sees it', () => {
		const [year] = ASSISTANT_SOURCES_READ_ON.split('-');
		expect(assistantGuide('en', FACTS).sourcesNote).toContain(`December ${year}`);
		expect(assistantGuide('it', FACTS).sourcesNote).toContain(`dicembre ${year}`);
	});
});
