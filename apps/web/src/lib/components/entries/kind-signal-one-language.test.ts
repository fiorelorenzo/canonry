/** A browser is sent one catalogue, and a kind's word is still read in either language. */
import { describe, expect, it, vi } from 'vitest';
import { en } from '#lib/i18n/en.ts';
import { it as italian } from '#lib/i18n/it.ts';
import { KindCatalogue, shippedKindViews } from '#lib/kinds.ts';
import { SHIPPED_KIND_WORDS } from '@canonry/lang';
import { kindFromWriting } from './kind-signal';

vi.mock('#lib/i18n/index.ts', async (original) => ({
	...(await original<typeof import('#lib/i18n/index.ts')>()),
	messages: () => en
}));

const kinds = new KindCatalogue(shippedKindViews(), 'en');

describe('kind words in a browser that holds English alone', () => {
	it('reads an Italian sentence', () => {
		expect(kindFromWriting('Tide Market', 'Un luogo sul molo.', kinds)?.kind).toBe('place');
	});

	it('keeps the words the two catalogues say', () => {
		for (const view of shippedKindViews()) {
			expect(SHIPPED_KIND_WORDS[view.key as keyof typeof SHIPPED_KIND_WORDS]).toEqual(
				[en, italian].map((catalogue) => catalogue.universe.index.filters.typeLabel(view.key))
			);
		}
	});
});
