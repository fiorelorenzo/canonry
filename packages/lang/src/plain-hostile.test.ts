/**
 * `plainWords` reads whole entries on the web process's one thread (LOR-2279): every pattern in it
 * has to take time in proportion to the text's length.
 */
import { describe, expect, it } from 'vitest';
import { plainWords } from './sentences.js';

const PIECES = [
	...['![', '[', '[[', '](', '(', ')', ']', '!', '*', '_', '|', '#', '-', '>', ' ', '\n', ':::'],
	...['![a](', '[a](', '[[a|', '](x', '- ', '| a ', '**', ' *a']
];
const LENGTH = 100_000;
const repeated = (piece: string) => piece.repeat(Math.ceil(LENGTH / piece.length)).slice(0, LENGTH);

describe('hostile text', () => {
	it('is said in time in proportion to it', () => {
		for (const text of PIECES.flatMap((piece) => [repeated(piece), `${repeated(piece)}x`])) {
			const started = performance.now();
			plainWords(text);
			expect(performance.now() - started, JSON.stringify(text.slice(0, 20))).toBeLessThan(500);
		}
	}, 60_000);
});
