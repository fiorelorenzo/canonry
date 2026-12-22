import { stripSecretsForPlayers } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { readParsedNote } from './parsed-note.ts';

const read = (...lines: string[]) => readParsedNote(lines.join('\n')).text;

describe('a note read by the parser', () => {
	it('lists what a paragraph hid line by line, once each', () => {
		expect(
			read('[[Aldric Vane|Aldric]] the king.', '[[Aldric Vane|Aldric]] again. %% dies %%')
		).toBe('Aldric the king.\nAldric again.\n:::gmnote\n- Aldric: [[Aldric Vane]]\n- dies\n:::');
	});

	it.each([
		['a comment on the opening fence', ':::secret %% x %%'],
		['a comment before the opening fence', '%% x %% :::secret'],
		['an embed on the opening fence', ':::secret ![[map.png]]'],
		['an embedded note on the opening fence', ':::secret ![[Plot]]']
	])('keeps a secret whole with %s', (_, fence) => {
		const text = read(
			'Open.',
			fence,
			'The [[Lord Vex|stranger]] waits.',
			'',
			'He is the heir.',
			':::',
			'After.'
		);

		expect(stripSecretsForPlayers(text).replace(/\n+/g, ' ')).toBe('Open. After.');
	});

	it('keeps a secret closed by a fence with a comment on it', () => {
		const text = read(':::secret', 'Hidden.', '::: %% end %%', 'Shown.');

		expect(stripSecretsForPlayers(text)).toBe('Shown.');
		expect(text).toContain('end');
	});

	it('hides HTML comments, closed or not', () => {
		const text = read('Seen. <!-- he is Vex -->', '', 'Also. <!--', 'plot: Vex dies');

		expect(stripSecretsForPlayers(text).replace(/\n+/g, ' ')).toBe('Seen. Also.');
		expect(text).toContain('he is Vex');
		expect(text).toContain('plot: Vex dies');
		expect(text).not.toContain('<!--');
	});
});
