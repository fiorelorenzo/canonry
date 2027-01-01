/** LOR-2091: the choices about rules pages as the screen draws them. */
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import type { RecognisedRulesPage } from '@canonry/import';
import type { ImportPreview } from '#lib/server/import-flow.ts';
import ImportIntake from './ImportIntake.svelte';

// The cost on the Start button reads the page's language and balance.
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), route: { id: null }, data: { locale: 'en' } }
}));

const page = (id: string, path: string, title = 'Harbour market'): RecognisedRulesPage => ({
	id,
	title,
	path,
	choice: 'keep',
	choices: ['keep', 'read', 'leave'],
	note: null
});
const maybe = (n: number): RecognisedRulesPage => ({
	...page(`doc-m${n}`, `m${n}.md`, `Tolls ${n}`),
	maybe: true,
	choice: 'read'
});

const preview: ImportPreview = {
	stage: 'preview',
	tempId: 'temp',
	fileName: 'vault.zip',
	fileBytes: 1024,
	playbookId: 'obsidian',
	recognised: 'markdown',
	pictureCount: 0,
	skipped: [],
	notices: [],
	documentCount: 2,
	estimatedMinutes: 1,
	estimatedCredits: 0,
	unchangedCount: 0,
	pages: 0,
	freePages: 0,
	pagePrice: 0,
	short: null,
	generationOff: false,
	rulesPages: [page('doc-1', 'north/market.md'), page('doc-2', 'south/market.md')],
	unreadCount: 0,
	readable: true,
	blocked: null
};

const body = (change: Partial<ImportPreview> = {}) =>
	render(ImportIntake, {
		props: {
			locale: 'en',
			preview: { ...preview, ...change },
			uploadAccept: '.zip',
			playbookIds: ['obsidian'],
			playbookLabels: { obsidian: 'Obsidian' },
			fakeDriverSupported: null
		}
	}).body;

describe('the rules pages of the quote screen', () => {
	it('tells two pages of one title apart by their path', () => {
		expect(body()).toContain('north/market.md');
		expect(body()).toContain('south/market.md');
	});

	it('sends with Start the choices on screen, scripting or not', () => {
		const radios = body().match(/<input[^>]*name="rules:doc-1"[^>]*>/g)!;

		// The radios are fields of the start form itself, and nothing else carries a choice to it.
		expect(radios).toHaveLength(3);
		for (const radio of radios) expect(radio).toContain('form="import-start"');
		expect(body()).not.toMatch(/type="hidden" name="rules:/);
	});
});

describe('the pages that only may be rules', () => {
	const sure = page('doc-1', 'market.md');

	it('come after the sure ones, under a line that says why', () => {
		const html = body({ rulesPages: [maybe(1), sure] });

		expect(html).toContain('1 page may be rules');
		expect(html.indexOf('Harbour market')).toBeLessThan(html.indexOf('1 page may be rules'));
		expect(html.indexOf('1 page may be rules')).toBeLessThan(html.indexOf('Tolls 1'));
		expect(html).not.toMatch(/<summary[^>]*>[^<]*may be rules/);
	});

	it('are folded away when there are more than a dozen', () => {
		const html = body({ rulesPages: Array.from({ length: 13 }, (_, i) => maybe(i)) });

		expect(html).toMatch(
			/<details[^>]*>\s*(<!--[^>]*-->)*<summary[^>]*>[^<]*13 pages may be rules/
		);
	});

	it('are offered as not read now when this import reads nothing', () => {
		expect(body({ rulesPages: [maybe(1)], readable: false })).toContain('Not read now');
		expect(body({ rulesPages: [maybe(1)] })).not.toContain('Not read now');
	});
});
