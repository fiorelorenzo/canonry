// LOR-2288: a sentence written as a secret is one, for every reader of a text, with no block
// around it.
import { describe, expect, it } from 'vitest';
import { keepPlot, plotUnits, secretLines } from './kept.js';
import { revealParts } from './partial.js';
import {
	fenceWritten,
	isPlayerVisibleSpan,
	maskSecretBlocks,
	splitFences,
	splitSecretBlocks,
	stripSecretsForPlayers,
	withoutSecretLines
} from './secret-blocks.js';
import { playersParagraphs, plainWords, sentenceSpans } from './sentences.js';
import { locateVisibleSentence, redactWithdrawn, visibleSpans } from './withdrawal.js';

const BODY = [
	'La locanda è piccola.',
	'',
	'SEGRETO: il cuoco è una spia. Vende mappe.',
	'',
	'- Solo GM: la cantina è murata.',
	'- Il vino è buono.',
	'',
	'> **Secret:** the well is dry.'
].join('\n');

const OPEN = 'La locanda è piccola.\n\n- Il vino è buono.';

describe('a sentence written as a secret', () => {
	it('is every sentence of a line that opens as one, in both languages and inside a list', () => {
		expect(secretLines(BODY)).toEqual([
			'SEGRETO: il cuoco è una spia.',
			'Vende mappe.',
			'- Solo GM: la cantina è murata.',
			'> **Secret:** the well is dry.'
		]);
		expect(withoutSecretLines(BODY)).toBe(OPEN);
	});

	it('is marked by the word and a colon, or the word in capitals and any punctuation', () => {
		for (const text of [
			'Segreto: x.',
			'secret: x.',
			'**Segreto**: x.',
			'Solo DM: x.',
			'DM only: x.',
			'Solo per il GM: x.',
			'SEGRETO - x.',
			'SECRET, x.',
			'SOLO GM. X.'
		]) {
			expect(secretLines(text), text).not.toEqual([]);
		}
	});

	it('is marked in the plural and as the notes of whoever runs the game', () => {
		for (const word of [
			'Segreti',
			'Secrets',
			'GM notes',
			'DM note',
			'Note del GM',
			'Note per il GM',
			'Nota per il DM'
		]) {
			for (const text of [
				`${word}: x.`,
				`${word.toUpperCase()} - x.`,
				`## ${word}\nx.`,
				`**${word}**\nx.`
			]) {
				expect(stripSecretsForPlayers(text), text).toBe('');
			}
		}
		const prose = '## Segreti della casa\nNote del custode: la porta cigola.';
		expect(stripSecretsForPlayers(prose)).toBe(prose);
	});

	it('is not ordinary prose that begins with the word', () => {
		const prose = [
			'Secret, narrow stairs lead up.',
			'Segreto, come sempre, fu il loro incontro.',
			'Secret \u2013 the name of the inn \u2013 is painted.',
			'Secret - or so they said.',
			'Segreto. Nessuna parola.',
			'Gm only, he said.',
			'Secret passages join the towers.',
			'Segreto di Pulcinella, the old tale.'
		];
		for (const text of prose) expect(stripSecretsForPlayers(text), text).toBe(text);
	});

	it('covers the rest of its line, however the line is wrapped, and no further', () => {
		const text = 'Il conte tace. Segreto: beve\nsangue. Poi dorme.\nAncora.\n\nIl pozzo.';
		expect(stripSecretsForPlayers(text)).toBe('Il conte tace.\n\nIl pozzo.');
		expect(stripSecretsForPlayers('- SEGRETO: a.\n  - b.\n- c.')).toBe('- c.');
		expect(stripSecretsForPlayers('> Segreto: a.\n> b.\nc.\n\nd.')).toBe('d.');
	});

	it('alone on a line, covers the list or the paragraph under it', () => {
		expect(stripSecretsForPlayers('A.\n\nSegreto:\n- b.\n- c.\n\n- d.\n\nE.')).toBe('A.\n\nE.');
		expect(stripSecretsForPlayers('A.\n\nSEGRETO\n\nb. c.\nd.\n\nE.')).toBe('A.\n\nE.');
		expect(stripSecretsForPlayers('**Segreto**\nb.\n\nE.')).toBe('E.');
		expect(stripSecretsForPlayers('A.\n**DM only**\nb.')).toBe('A.');
		expect(stripSecretsForPlayers('Segreto: ecco le prove:\n- b.\n\nE.')).toBe('E.');
		expect(stripSecretsForPlayers('Solo DM:\n\n| x |\n|---|\n| y |\n\nE.')).toBe('E.');
		// A bare word that is neither marked, bold nor in capitals says nothing.
		expect(stripSecretsForPlayers('Segreto\n\nE.')).toBe('Segreto\n\nE.');
	});

	it('as a heading, covers its section', () => {
		const text = 'A.\n\n## Segreto\n\nb.\n\n### Prove\n\n- c.\n\n## Il porto\n\nd.';
		expect(stripSecretsForPlayers(text)).toBe('A.\n\n## Il porto\n\nd.');
		expect(stripSecretsForPlayers('# Solo DM\nb.')).toBe('');
		expect(stripSecretsForPlayers('## Secret passages\nb.')).toBe('## Secret passages\nb.');
		expect(secretLines(':::secret\nSegreto: già nascosto.\n:::')).toEqual([]);
	});

	it('is found and hidden in one pass over many lines', () => {
		const start = performance.now();
		const labels = 'Segreto:\n'.repeat(20_000);
		expect(stripSecretsForPlayers(`${labels}x.`)).toBe('');
		const items = '- Segreto:\n  - x.\n'.repeat(10_000);
		expect(stripSecretsForPlayers(items)).toBe('');
		const apart = 'Vende pane. Segreto: x.\n\n'.repeat(20_000);
		expect(secretLines(apart)).toHaveLength(20_000);
		expect(stripSecretsForPlayers(apart)).not.toContain('x.');
		expect(fenceWritten(apart).match(/^:::secret$/gm)).toHaveLength(20_000);
		expect(plotUnits(apart)).toHaveLength(20_000);
		expect(performance.now() - start).toBeLessThan(4000);
	});

	it('is found in one pass over a long line', () => {
		const line = `SEGRETO: ${'Il conte tace. '.repeat(40_000)}`;
		const start = performance.now();
		expect(secretLines(line)).toHaveLength(40_000);
		expect(performance.now() - start).toBeLessThan(4000);
	});

	it('is secret to every reader of a text, and a fence is still only what the GM fenced', () => {
		expect(stripSecretsForPlayers(BODY)).toBe(OPEN);
		expect(plainWords(BODY, { players: true })).not.toContain('spia');
		expect(playersParagraphs(BODY)).not.toContain('spia');
		expect(
			splitSecretBlocks(BODY)
				.filter((segment) => segment.kind === 'secret')
				.map((segment) => BODY.slice(segment.start, segment.end))
		).toEqual(secretLines(BODY));
		expect(sentenceSpans(BODY).find((span) => span.text === 'Vende mappe.')?.block).toBe('secret');
		expect(splitFences(BODY).map((segment) => segment.kind)).toEqual(['body']);
		expect(
			revealParts(BODY).flatMap((part) =>
				part.kind === 'sentence' && part.fence ? [part.fence] : []
			)
		).toEqual(['secret', 'secret', 'secret', 'secret']);
	});

	it('is never quoted where a player may read', () => {
		const at = BODY.indexOf('il cuoco');
		const end = at + 'il cuoco è una spia.'.length;
		expect(isPlayerVisibleSpan(BODY, at, end)).toBe(false);
		expect(isPlayerVisibleSpan(BODY, 0, 'La locanda è piccola.'.length)).toBe(true);
		expect(locateVisibleSentence(BODY, at, end, BODY)).toBeNull();
	});

	it('leaves what players were told once the GM writes it as one', () => {
		const read = 'Vende pane. La botola porta al molo.';
		const now = 'Vende pane.\n\nSegreto: La botola porta al molo.';
		const at = read.indexOf('La botola');
		const visible = visibleSpans(read, now);
		expect(visible(at, read.length)).toBe(false);
		expect(visible(0, 'Vende pane.'.length)).toBe(true);
		expect(redactWithdrawn(read, now)).toBe('Vende pane.');
	});

	it('is kept from a writer of open text and goes back where it stood', () => {
		const text = 'Vende pane. Segreto: è una spia. Dorme poco.';
		const { masked, restore } = maskSecretBlocks(text);
		expect(masked).not.toContain('spia');
		expect(restore(masked)).toBe(text);
		expect(restore(masked.replace('Vende pane.', 'Vende pane e vino.'))).toContain(
			'Vende pane e vino. Segreto: è una spia. Dorme poco.'
		);
	});

	it('takes its own block when the GM presses for one', () => {
		const text = 'Vende pane. Segreto: è una spia.';
		const blocked = keepPlot(text, secretLines(text));
		expect(blocked).toBe('Vende pane.\n\n:::secret\nSegreto: è una spia.\n:::');
		expect(secretLines(blocked)).toEqual([]);
	});
});
