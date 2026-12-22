/**
 * LOR-1276: the mark in the entry's text, as the GM reads it, and nowhere in what players see.
 */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { FlagView } from '#lib/components/audit/flag-view.js';
import { underlineMarkdown } from '#lib/components/entry/decorate.ts';
import EntryProseWithSecrets from './EntryProseWithSecrets.svelte';

const BODY = [
	'He drinks alone. Dismissed from the watch in the thaw.',
	'',
	':::secret',
	'He still commands it.',
	':::'
].join('\n');

const side = (quote: string, entitySlug: string, entityName: string) => ({
	key: quote,
	entityName,
	entitySlug,
	quote,
	line: null,
	saidBy: null,
	readingClaimId: null
});
const flags: FlagView[] = [
	{
		id: 'f1',
		source: 'rules',
		reason: 'r',
		sides: [
			side('Dismissed from the watch in the thaw.', 'vane', 'Aldric Vane'),
			side('He still commands it.', 'vane', 'Aldric Vane')
		],
		entries: []
	}
];

const prose = (more: Record<string, unknown> = {}) =>
	render(EntryProseWithSecrets, {
		props: {
			body: BODY,
			universeSlug: 'world',
			mentionTargets: [],
			locale: 'en',
			flags,
			entrySlug: 'vane',
			showViewControl: false,
			...more
		}
	}).body;

describe('the mark in an entry', () => {
	it('follows each sentence with a named link to its card, inside a secret block too', () => {
		const html = prose();
		expect(html.match(/data-flagged/g)).toHaveLength(2);
		const links = html.match(/<a [^>]*class="flag-mark[^>]*>/g)!;
		expect(links).toHaveLength(2);
		for (const link of links) {
			expect(link).toContain('href="/w/world/proposals?item=f1"');
			expect(link).toContain('aria-label="Does not add up with another sentence here. See both."');
			expect(link).not.toContain('lore');
		}
	});

	it('keeps the mark beside a waiting proposal on the same sentence', () => {
		const html = prose({
			markedSentences: new Map([
				['Dismissed from the watch in the thaw.', { proposalId: 'p', planId: null }]
			])
		});
		expect(html).toContain('ai-change-bar-block');
		expect(html.match(/data-flagged/g)).toHaveLength(2);
	});

	it('is drawn in no players’ view', () => {
		const html = prose({ view: 'player' });
		expect(html).toContain('Dismissed from the watch in the thaw.');
		expect(html).not.toMatch(/flag-mark|data-flagged|[\uE000-\uE003]/);
	});

	it('leaves the writing view the same text, on a line where the sentence is', () => {
		const at = BODY.indexOf('Dismissed');
		const html = underlineMarkdown(BODY, [{ start: at, end: at + 9 }]);
		expect(html).toContain('<span class="line-derived" data-flagged>Dismissed</span>');
		expect(html.replace(/<[^>]*>/g, '')).toBe(BODY);
		expect(underlineMarkdown(BODY, [])).toBe('');
	});
});
