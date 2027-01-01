/** LOR-2284: the recap's texts survive a correction with their secrets and their names. */
import { describe, expect, it } from 'vitest';
import { addedBy, byMoment, compose, recapSentences, splitGm, withRecap } from './recap.ts';

const before = 'Notes from last week.\n';
const after = `Notes from last week.

## Riassunto

- [[Madre Sennah]] vi ha versato da bere.
- Dal molo siete tornati al [[Ratto Dorato]].

:::gmnote
- Sennah ha mentito.
:::`;

describe('a correction of the recap', () => {
	it('keeps what the entry said, the names and what only the GM knows', () => {
		const { head, added } = addedBy(before, after);
		const { open, gm } = splitGm(added);
		expect(recapSentences(open).lines).toHaveLength(2);
		const rewritten = withRecap(
			open,
			'Madre Sennah vi ha offerto il vino.\nSiete tornati al Ratto Dorato.\n'
		);
		expect(compose(head, rewritten, gm)).toBe(`Notes from last week.

## Riassunto

- [[Madre Sennah]] vi ha offerto il vino.
- Siete tornati al [[Ratto Dorato]].

:::gmnote
- Sennah ha mentito.
:::`);
	});

	it('writes nothing of the GM block into the open text', () => {
		expect(splitGm(addedBy(before, after).added).open).not.toContain('mentito');
	});
});

describe('moments', () => {
	it('puts a thing beside the sentence that names it, wherever it was first said', () => {
		const groups = byMoment(
			[
				{ atMs: 0, sentence: 'They left the inn.' },
				{ atMs: 60, sentence: 'They found the Brackish Hand.' }
			],
			[{ atMs: 10, name: 'brackish hand' }]
		);
		expect(groups.map((group) => group.length)).toEqual([0, 1]);
	});
	it('puts each thing with the last moment begun by then, early ones with the first', () => {
		const groups = byMoment(
			[{ atMs: 10 }, { atMs: 50 }],
			[{ atMs: 70 }, { atMs: 0 }, { atMs: 50 }, { atMs: 20 }]
		);
		expect(groups.map((group) => group.map((one) => one.atMs))).toEqual([
			[0, 20],
			[50, 70]
		]);
	});
});
