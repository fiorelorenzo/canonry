/** LOR-1601: what a copy of only some of an entry's sentences reads. */
import { describe, expect, it } from 'vitest';
import { composeRevealed, revealParts, type RevealSentence } from './partial.js';
import { stripSecretsForPlayers } from './secret-blocks.js';

const BODY = `Aldric was a captain. He was dismissed. He answers to [[The Ashen Ledger]] now.

## Habits

He counts exits
before he sits. He drinks alone.

- A grey coat. Worn thin.
- A brass ring.

## What he wants

His name back.

:::secret
He owes Mother Sennah.
:::

:::gmnote
Kill him in act two.
:::
`;

const sentences = (body: string): RevealSentence[] =>
	revealParts(body).filter((part) => part.kind === 'sentence');

const choose = (body: string, ...starts: string[]) =>
	new Set(
		sentences(body)
			.filter((sentence) => starts.some((start) => sentence.text.startsWith(start)))
			.map((sentence) => sentence.key)
	);

const headings = (body: string) =>
	new Set(revealParts(body).flatMap((part) => (part.kind === 'heading' ? [part.key] : [])));

/** The chosen sentences with every title ticked, as the chooser starts them. */
const read = (body: string, ...starts: string[]) =>
	stripSecretsForPlayers(composeRevealed(body, choose(body, ...starts), '', headings(body)));

describe('a copy of some sentences (LOR-1601)', () => {
	it('lists sentences in reading order, saying which a fence hides', () => {
		expect(
			revealParts(BODY).map((part) =>
				part.kind === 'heading' ? `# ${part.text}` : [part.fence, part.text].join(' ').trim()
			)
		).toEqual([
			'Aldric was a captain.',
			'He was dismissed.',
			'He answers to [[The Ashen Ledger]] now.',
			'# Habits',
			'He counts exits before he sits.',
			'He drinks alone.',
			'A grey coat.',
			'Worn thin.',
			'A brass ring.',
			'# What he wants',
			'His name back.',
			'secret He owes Mother Sennah.',
			'gmnote Kill him in act two.'
		]);
	});

	it('keeps the chosen sentences in their order and blocks, and no others', () => {
		expect(read(BODY, 'He answers', 'Aldric', 'Worn thin', 'A brass')).toBe(
			'Aldric was a captain. He answers to [[The Ashen Ledger]] now.\n\n' +
				'## Habits\n\n- Worn thin.\n- A brass ring.'
		);
	});

	it('leaves out a heading with no chosen sentence under it', () => {
		expect(read(BODY, 'His name')).toBe('## What he wants\n\nHis name back.');
		expect(read(BODY, 'He was')).toBe('He was dismissed.');
	});

	it('keeps a heading whose sentences sit under its subheadings', () => {
		const body = '# One\n\n## Two\n\nDeep. \n\n# Three\n\nFar.';
		expect(read(body, 'Deep')).toBe('# One\n\n## Two\n\nDeep.');
	});

	it('never shows a fenced sentence, even one asked for, and keeps the fences in the copy', () => {
		const all = new Set(sentences(BODY).map((sentence) => sentence.key));
		const copy = composeRevealed(BODY, all);

		expect(stripSecretsForPlayers(copy)).not.toContain('Sennah');
		expect(copy).toContain(':::secret\nHe owes Mother Sennah.\n:::');
	});

	it('says the same sentences when composed again from its own result', () => {
		const chosen = choose(BODY, 'Aldric', 'He counts', 'A grey');
		const copy = composeRevealed(BODY, chosen, '', headings(BODY));

		expect(composeRevealed(copy, chosen, '', headings(BODY))).toBe(copy);
		expect(
			sentences(copy)
				.filter((sentence) => sentence.fence === null)
				.map((sentence) => sentence.key)
		).toEqual([...chosen]);
	});

	it('keeps a sentence as many times as the copy read holds it, under the same heading first', () => {
		const first = '## Rumours\n\nHe was at the docks.\n\nHe sails.';
		const copy = composeRevealed(first, new Set(['he was at the docks.']), '', headings(first));
		const later =
			'## Ola killed the king\n\nHe was at the docks.\n\n## Rumours\n\nHe was at the docks.';

		expect(composeRevealed(later, new Set(), copy)).toBe('## Rumours\n\nHe was at the docks.');
		// Moved, the sentence stays theirs; its new heading does not until it is ticked.
		expect(composeRevealed('## Docks\n\nHe was at the docks.', new Set(), copy)).toBe(
			'He was at the docks.'
		);
	});

	it('keeps a ticked heading that has nothing to read under it, so all of an entry can be told', () => {
		const body = 'He waits.\n\n## Debts\n\n:::secret\nHe owes Sennah.\n:::\n\n## Later';
		const all = new Set(sentences(body).flatMap((s) => (s.fence === null ? [s.key] : [])));
		const copy = composeRevealed(body, all, '', headings(body));

		expect(revealParts(copy)).toEqual(revealParts(body));
		expect(composeRevealed(body, new Set(), copy)).toBe(copy);
		expect(composeRevealed(body, all)).not.toMatch(/Debts|Later/);
	});

	it('matches a title they read to the one over their sentences, not to a namesake before it', () => {
		const body = '## Past\n\n### Rumours\n\nHe sailed.\n\n## Present\n\n### Rumours\n\nHe is back.';
		const copy = composeRevealed(body, choose(body, 'He is back'), '', headings(body));

		expect(copy).toBe('## Present\n\n### Rumours\n\nHe is back.');
		expect(composeRevealed(body, new Set(), copy)).toBe(copy);
	});

	it('has a heading only when it was ticked or they already read it', () => {
		const told = composeRevealed(BODY, choose(BODY, 'His name'), '', headings(BODY));
		expect(stripSecretsForPlayers(composeRevealed(BODY, choose(BODY, 'His name')))).toBe(
			'His name back.'
		);
		// Renamed, or new above what they read: neither was ever ticked.
		const renamed = BODY.replace('## What he wants', '# The traitor\n\n## His price');
		expect(stripSecretsForPlayers(composeRevealed(renamed, new Set(), told))).toBe(
			'His name back.'
		);
		expect(
			stripSecretsForPlayers(composeRevealed(renamed, new Set(), told, new Set(['the traitor'])))
		).toBe('# The traitor\n\nHis name back.');
	});

	it('takes a table or a code block whole', () => {
		const body = 'Intro.\n\n| a | b |\n| - | - |\n| 1. One | 2 |\n\n```\nx. Y.\n```';
		expect(sentences(body).map((sentence) => sentence.text)).toEqual([
			'Intro.',
			'| a | b |\n| - | - |\n| 1. One | 2 |',
			'```\nx. Y.\n```'
		]);
	});
});
