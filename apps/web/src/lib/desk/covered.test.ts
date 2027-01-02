/**
 * LOR-2283, guardrail 6: whatever is typed on a screen the players can see, no word of a secret
 * is drawn. The world here marks every word players were not given with "ZQ", and every view the
 * desk can make of every phrase is searched for it.
 */
import { secretSentences } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { parseDesk, suggest, type DeskScene } from '#lib/command/desk.ts';
import { lineOf, logLine, rowView, type Words } from '#lib/components/desk/words.ts';
import { messages } from '#lib/i18n/index.ts';
import { coveredEvening, coveredWorld } from './covered.ts';
import { reduce, type Action, type Deed } from './evening.ts';
import { lastLines } from './prepare.ts';
import { hiddenSentences, indexWorld, peopleAt, type DeskEntry, type DeskWorld } from './world.ts';

const entry = (
	id: string,
	name: string,
	kind: string,
	body: string,
	more: Partial<DeskEntry> = {}
): DeskEntry => ({
	id,
	slug: id,
	name,
	aliases: [],
	kind,
	type: kind,
	onlyYou: false,
	body,
	coverId: null,
	players: 'none',
	playersName: null,
	playersText: null,
	ordinal: null,
	...more
});

const world: DeskWorld = {
	entries: [
		entry(
			'oriel',
			'Oriel ZQsurname',
			'character',
			'Oriel poisoned the ZQduke.\n\n:::secret\nHe hides in the ZQcellar.\n:::',
			{ aliases: ['The ZQmask'] }
		),
		entry(
			'aldric',
			'Aldric',
			'character',
			'A captain. He tore the ZQpage.\n\nSEGRETO: the ZQwell is dry.',
			{
				players: 'part',
				playersName: 'Aldric',
				playersText: 'A captain.'
			}
		),
		entry('mole', 'ZQmole', 'character', 'The ZQcellar waits.', { onlyYou: true }),
		entry('rat', 'Rat', 'place', 'An inn. The ZQcellar leads out.', {
			players: 'part',
			playersName: 'Rat',
			playersText: 'An inn.'
		}),
		entry('vault', 'ZQvault', 'place', 'Gold.')
	],
	ties: [
		{ from: 'oriel', to: 'rat', label: 'ZQhides in', inverse: 'ZQhides', secret: true, mark: null },
		{ from: 'aldric', to: 'rat', label: 'ZQowns', inverse: 'ZQowned', secret: false, mark: null }
	],
	rules: [
		{ id: 'r', title: 'Encounters', body: '## Cellar\n| d2 | What |\n|---|---|\n| 1-2 | ZQrats |' }
	],
	sounds: [{ placeId: 'vault', packId: 'p', layers: 1 }]
};

const full = indexWorld(world);
const covered = indexWorld(coveredWorld(world));

const scene: DeskScene = {
	placeId: 'rat',
	previousPlaceId: 'vault',
	present: ['aldric', 'oriel', 'mole'],
	made: ['Bram'],
	turns: true,
	recording: 'on',
	safe: true,
	ai: true,
	seed: 0
};

const act = (deed: Deed, i: number): Action =>
	({ ...deed, id: `a${i}`, evening: 'e', at: '2027-01-01T20:00:00.000Z' }) as Action;

const actions: Action[] = (
	[
		{ kind: 'start', sessionId: null, placeId: 'rat', present: ['aldric', 'oriel'] },
		{ kind: 'note', text: 'ZQnote', aboutId: 'oriel' },
		{ kind: 'mark', label: 'ZQmark' },
		{ kind: 'made', name: 'Bram', role: 'ZQspy' },
		{ kind: 'turns', order: [{ name: 'Oriel ZQsurname', score: 12 }] },
		{ kind: 'next' },
		{ kind: 'roll', label: 'Encounters: ZQrats', total: 1, rolls: [1] },
		{ kind: 'stopped', text: 'ZQstopped' },
		{ kind: 'here', entityId: 'mole', present: true },
		{ kind: 'place', placeId: 'vault', present: ['oriel'] }
	] as Deed[]
).map(act);

const VERBS = [
	'',
	'nota',
	'note',
	'andiamo a',
	'go to',
	'arriva',
	'enter',
	'rivela',
	'reveal',
	'rivela che',
	'nascondi',
	'hide',
	'nome',
	'png',
	'improvvisa',
	'turni',
	'tabella',
	'tira su',
	'suono',
	'segna',
	'regola',
	'quanto costa',
	'chi è',
	"dov'è",
	'cosa sanno di'
];
// Words players were not given, typed as somebody would: without the marker.
const OBJECTS = [
	'',
	'oriel',
	'oriel poisoned',
	'oriel 14',
	'aldric',
	'aldric tore',
	'mole',
	'rat',
	'vault',
	'cellar',
	'encounters',
	'the mask'
];
const ALONE = ['aldric esce', 'oriel se ne va', 'copri', 'scopri', 'annulla', 'chiudi', 'aiuto'];

const t = messages('en').desk;

describe('a covered screen', () => {
	const evening = coveredEvening(reduce(actions), full);
	const words: Words = { index: covered, t, safe: true, nextTurn: '', undoable: '' };

	it('draws no secret word, whatever is typed', () => {
		const typed = [
			...VERBS.flatMap((verb) => OBJECTS.map((object) => `${verb} ${object}`)),
			...ALONE
		];
		const leaks: string[] = [];
		for (const text of typed) {
			for (const row of parseDesk(covered, text, scene)) {
				const view = rowView(row, words);
				const drawn = [view.title, view.detail, view.does, view.verb ?? ''].join(' | ');
				// What the GM typed is on the screen already.
				if (drawn.replaceAll(text.trim(), '').includes('ZQ')) leaks.push(`${text}: ${drawn}`);
			}
		}
		for (const row of suggest(covered, scene)) {
			const view = rowView(row, words);
			if (`${view.title} ${view.detail}`.includes('ZQ')) leaks.push(`suggest: ${view.title}`);
		}
		expect(leaks).toEqual([]);
	});

	it('draws no secret word on its cards, its log or where the party stopped', () => {
		const cards = covered.entries.map(
			(one) =>
				`${one.name} ${lineOf(one, true)} ${hiddenSentences(one)
					.map((hidden) => hidden.sentence)
					.join(' ')}`
		);
		const log = evening.done.map((one) => logLine(one, words, ''));
		const last = lastLines(
			covered,
			{ sessionId: null, placeId: 'rat', actions },
			{ sentenceOf: (name) => name, revealed: (names) => names, note: (text) => text },
			true
		);
		const held = [
			...evening.notes.map((one) => one.text),
			...evening.marks.map((one) => one.label),
			...evening.made.map((one) => `${one.name} ${one.role}`),
			...evening.turns!.order.map((one) => one.name),
			evening.stopped
		];
		expect([...cards, ...log, ...last, ...held].join('\n')).not.toContain('ZQ');
	});

	it('keeps the untold name of a fighter off the order, and the told ones on it', () => {
		const turns = reduce([
			...actions.slice(0, 1),
			act(
				{
					kind: 'turns',
					order: [
						{ name: 'Oriel ZQsurname', score: 12 },
						{ name: 'Aldric', score: 9 }
					]
				},
				99
			)
		]);
		expect(coveredEvening(turns, full).turns!.order.map((one) => one.name)).toEqual(['', 'Aldric']);
	});

	it('can neither read nor give a secret sentence (LOR-2289)', () => {
		// Uncovered there are secrets to give, a block's and a written one, and words that reach them.
		const held = (from: typeof full) =>
			from.entries.flatMap((one) => secretSentences(one.body).map((secret) => secret.text));
		expect(held(full)).toEqual(['He hides in the ZQcellar.', 'The ZQwell is dry.']);
		const asked = (from: typeof full, safe: boolean) =>
			['rivela zqwell dry', 'reveal zqcellar hides', 'rivela che zqwell dry'].flatMap((text) =>
				parseDesk(from, text, { ...scene, safe }).filter(
					(row) => row.kind === 'reveal' && row.sentence !== null
				)
			);
		expect(asked(full, false).length).toBeGreaterThan(0);

		// Covered, the screen holds none of them and no press can name one.
		expect(held(covered)).toEqual([]);
		expect(covered.entries.flatMap((one) => hiddenSentences(one))).toEqual([]);
		expect(asked(covered, true)).toEqual([]);
		expect(asked(full, true)).toEqual([]);
	});

	it('holds every untold name back while only the first, covered, world is here', () => {
		const names = coveredEvening(reduce(actions), covered, true).turns!.order.map(
			(one) => one.name
		);
		expect(names.join('')).not.toContain('ZQ');
	});

	it('brings nobody in, and lists nobody, through a secret tie, covered or not', () => {
		expect(peopleAt(full, 'rat')).toEqual(['aldric']);
		expect(peopleAt(covered, 'rat')).toEqual([]);
	});
});
