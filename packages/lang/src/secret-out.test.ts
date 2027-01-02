// LOR-2289: one secret sentence given to the players. That sentence alone leaves the hidden part
// of the GM's text, and everything else that was hidden stays hidden.
import { describe, expect, it } from 'vitest';
import { revealParts } from './partial.js';
import { hideGiven, openSecret, secretSentences } from './secret-out.js';
import { stripSecretsForPlayers } from './secret-blocks.js';

/** Each secret sentence of `body` that can be opened, with what the entry then reads. */
const opened = (body: string) =>
	secretSentences(body).flatMap((one) => openSecret(body, one.from) ?? []);

/** What players read of `body` once the sentence that says `text` is given. */
const give = (body: string, text: string) => {
	const found = opened(body).find((one) => one.text === text);
	expect(found, `${text} in ${body}`).toBeDefined();
	const read = stripSecretsForPlayers(found!.body).replace(/\n{3,}/g, '\n\n');
	return { body: found!.body, read };
};
const offered = (body: string) => opened(body).map((one) => one.text);

const flat = (text: string) =>
	text
		.replace(/^[ \t]*(?:>[ \t]*)+/gm, '')
		.replace(/\s+/g, ' ')
		.trim();
const published = (body: string) =>
	revealParts(body).flatMap((part) =>
		part.kind === 'sentence' && part.fence === null ? [flat(part.text)] : []
	);

describe('a secret sentence given to the players', () => {
	it('is the one pressed, without its opening word, and the rest of the line stays hidden', () => {
		const body = 'Vende pane.\n\nSEGRETO: il cuoco è una spia. Vende mappe. Dorme poco.\n\nBeve.';
		expect(offered(body)).toEqual(['Il cuoco è una spia.', 'Vende mappe.', 'Dorme poco.']);
		expect(give(body, 'Il cuoco è una spia.').read).toBe(
			'Vende pane.\n\nIl cuoco è una spia.\n\nBeve.'
		);
		const middle = give(body, 'Vende mappe.');
		expect(middle.read).toBe('Vende pane.\n\nVende mappe.\n\nBeve.');
		expect(middle.body).toContain('SEGRETO: il cuoco è una spia.\n:::');
	});

	it('stays in its line when nothing else was hidden with it', () => {
		expect(give('Il conte tace. Segreto: beve sangue.', 'Beve sangue.').body).toBe(
			'Il conte tace. Beve sangue.'
		);
	});

	it('comes out of a block, one of several, a second after the first', () => {
		const body = 'A.\n\n:::secret\nHe lies. She steals. They know.\n:::\n\nB.';
		const first = give(body, 'She steals.');
		expect(first.read).toBe('A.\n\nShe steals.\n\nB.');
		expect(give(first.body, 'They know.').read).toBe('A.\n\nShe steals.\n\nThey know.\n\nB.');
	});

	it('is one item of a list, or a whole table, of a block', () => {
		const body =
			':::secret\n- a key\n- a debt\n  - to Vane\n\n| who | owes |\n|---|---|\n| Orlo | 3 |\n:::';
		expect(give(body, 'a debt').read).toBe('- a debt');
		const table = '| who | owes |\n|---|---|\n| Orlo | 3 |';
		expect(give(body, table).read).toBe(table);
	});

	it('is one item under a label that covers a list, and the others stay under it', () => {
		const body = 'A.\n\nSegreto:\n- the cellar is walled\n- the well is dry';
		expect(offered(body)).toEqual(['the cellar is walled', 'the well is dry']);
		expect(give(body, 'the well is dry').read).toBe('A.\n\n- the well is dry');
	});

	it('is never a heading, the opening word alone or a note for the GM', () => {
		expect(offered('## Segreto\nx.')).toEqual(['x.']);
		expect(offered(':::gmnote\nPlay it slow.\n:::')).toEqual([]);
		expect(offered('He keeps the gate.')).toEqual([]);
	});

	it('does not run into the line before it', () => {
		const body = 'Il duca sorride\nSegreto: mente.';
		expect(give(body, 'Mente.').read).toBe('Il duca sorride\n\nMente.');
	});

	it('keeps one quote mark, and is never half of what is in bold', () => {
		expect(give('> Segreto:\n> la porta mente.', 'La porta mente.').body).not.toContain('> >');
		const bold = ':::secret\n**Vane lies. He steals.** They know.\n:::';
		expect(offered(bold)).toEqual(['**Vane lies. He steals.** They know.']);
		expect(offered('SEGRETO: **Vane lies. He steals.')).toEqual([]);
	});

	it('is listed in one pass over many', () => {
		const body = `:::secret\n${'He lies to Vane about the debt. '.repeat(800)}\n:::\n\n${'Segreto: x.\n\n'.repeat(800)}`;
		const start = performance.now();
		expect(secretSentences(body)).toHaveLength(1600);
		expect(performance.now() - start).toBeLessThan(500);
	});

	it('publishes exactly the sentence shown, over any text', () => {
		const PIECES = [
			'Il duca sorride',
			'Beve.',
			'He lies.',
			'Segreto: mente.',
			'SEGRETO - paga Vane.',
			'Segreto:',
			'## Segreto',
			':::secret',
			':::',
			'- una chiave',
			'1.',
			'1. una porta.',
			'> la porta',
			'> Segreto:',
			'**grassetto. fine.**',
			'**aperto.',
			'| a | b |',
			'|---|---|',
			'```',
			'[[Vane]] sa.',
			''
		];
		let seed = 7;
		const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
		for (let round = 0; round < 1500; round++) {
			let body = '';
			for (let i = next(9) + 1; i > 0; i--) {
				body += PIECES[next(PIECES.length)]! + [' ', '\n', '\n', '\n\n'][next(4)]!;
			}
			const before = published(body);
			for (const one of opened(body)) {
				const added = published(one.body);
				const lost = before.filter((text) => {
					const at = added.indexOf(text);
					if (at === -1) return true;
					added.splice(at, 1);
					return false;
				});
				const shown = JSON.stringify(body);
				expect(lost, shown).toEqual([]);
				expect(added.join(' '), shown).toBe(flat(one.text));
			}
		}
	});

	it('never offers the number of a list on its own', () => {
		for (const body of [':::secret\n1.\n2. la porta\n:::', 'Segreto:\n1.\n2. la porta']) {
			expect(secretSentences(body).map((one) => one.text)).toEqual(['la porta']);
		}
	});

	it('does not grow with the square of what an unclosed mark swallows', () => {
		const body = `:::secret\n**${'He lies. '.repeat(20_000)}\n:::`;
		const start = performance.now();
		expect(secretSentences(body)).toEqual([]);
		expect(performance.now() - start).toBeLessThan(1000);
	});
});

describe('a given sentence hidden again', () => {
	/** Gives the sentence that says `text`, then hides it: the entry keeps it from players. */
	const back = (body: string, text: string, which = 0) => {
		const one = secretSentences(body).filter((secret) => secret.text === text)[which]!;
		const given = openSecret(body, one.from)!;
		const hidden = hideGiven(given.body, given.text, given.nth)!;
		expect(hidden, given.body).not.toBeNull();
		return hidden;
	};

	it.each([
		['a numbered list', ':::secret\n1. la porta\n2. il muro\n:::', 'la porta'],
		[
			'a whole table',
			':::secret\n| a | b |\n|---|---|\n| 1 | 2 |\n:::',
			'| a | b |\n|---|---|\n| 1 | 2 |'
		],
		['the line after a code block', 'Uno.\n\n```\nx\n```\nSegreto: la chiave.', 'La chiave.'],
		['a piece of a line', 'Il conte tace. Segreto: beve.', 'Beve.']
	])('goes under a block again in %s', (_, body, text) => {
		const hidden = back(body, text);
		expect(stripSecretsForPlayers(hidden)).not.toContain(text.split('\n').at(-1));
		expect(secretSentences(hidden).map((one) => one.text)).toContain(text);
	});

	it('is the one that was given, not another that reads the same', () => {
		const body = 'He lies.\n\nWait.\n\n:::secret\nHe lies.\n:::';
		const hidden = back(body, 'He lies.');
		expect(stripSecretsForPlayers(hidden).trim()).toBe('He lies.\n\nWait.');
		expect(hidden.indexOf('He lies.')).toBe(0);
	});
});
