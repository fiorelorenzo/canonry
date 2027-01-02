import { describe, expect, it } from 'vitest';
import { choose, type Choice } from './choose.ts';
import { EXAMPLE_ENTRIES, EXAMPLES } from './examples.ts';
import { HELD_OUT } from './held-out.ts';
import { remember, type Memory } from './memory.ts';
import { appCommands } from './world-commands.ts';

const commands = appCommands('w', 'en');

const world = { entries: EXAMPLE_ENTRIES, commands, create: true, ask: true };

const said = (row: Choice | undefined) => {
	if (!row) return 'nothing';
	if (row.kind === 'open') return `open:${row.id}`;
	if (row.kind === 'command') return `go:${row.id}`;
	return row.kind;
};

const enter = (text: string, over: Partial<Parameters<typeof choose>[0]> = {}) => {
	const chosen = choose({ ...world, ...over, text });
	return said(chosen.rows[chosen.selected]);
};

describe('what Enter does with what was typed', () => {
	it(`is what the GM meant, over ${EXAMPLES.length} typed examples in two languages`, () => {
		const wrong = EXAMPLES.flatMap(([typed, expected]) => {
			const got = enter(typed);
			return got === expected ? [] : [`${typed}: ${got}, not ${expected}`];
		});
		console.info(`one field: ${EXAMPLES.length - wrong.length}/${EXAMPLES.length} examples`);
		expect(wrong).toEqual([]);
	});

	it('is what was meant most times over examples the rules never saw', () => {
		// Written when a kind of entry and a theme had no command of their own: the command that
		// took their place counts as the one it came from.
		const was = (got: string) =>
			got
				.replace(/^go:new-(character|place|faction|item|event)$/, 'go:new-entry')
				.replace(/^go:theme-\w+$/, 'go:settings-appearance');
		const wrong = HELD_OUT.filter(([typed, expected]) => was(enter(typed)) !== expected);
		process.stdout.write(
			`one field, held out: ${HELD_OUT.length - wrong.length}/${HELD_OUT.length}\n` +
				wrong.map(([typed, expected]) => `  ${typed}: ${enter(typed)}, not ${expected}\n`).join('')
		);
		// The floor is what was measured, so that a change of rules cannot quietly lose ground.
		expect(HELD_OUT.length - wrong.length).toBeGreaterThanOrEqual(53);
	});

	it('never offers to make an entry out of a question', () => {
		for (const typed of [
			'Chi tiene la taverna e chi serviva prima?',
			'chi serviva prima',
			'a chi deve soldi Corvin',
			'Where does the watch sleep',
			'Mara?'
		]) {
			for (const ask of [true, false]) {
				const { rows } = choose({ ...world, ask, text: typed });
				expect(
					rows.map((row) => row.kind),
					typed
				).not.toContain('create');
			}
		}
		// A title is a name, whatever word opens it.
		expect(enter('Where The River Bends', { ask: false })).toBe('create');
	});

	it('never asks and never offers to where nothing can be asked', () => {
		for (const [typed] of EXAMPLES) {
			const { rows } = choose({ ...world, ask: false, text: typed });
			expect(rows.some((row) => row.kind === 'ask')).toBe(false);
		}
		expect(enter('chi è Mara', { ask: false })).toBe('open:mara');
		expect(enter('Lia Marsh', { ask: false })).toBe('create');
		expect(enter('mappa', { ask: false })).toBe('go:nav-map');
	});

	it('lists what can be opened first, then making it, then asking', () => {
		const { rows } = choose({ ...world, text: 'porto' });
		expect(rows.map((row) => row.kind)).toEqual(['open', 'create', 'ask']);
	});

	it('offers no second entry under a name there already is', () => {
		expect(choose({ ...world, text: 'mara' }).rows.some((row) => row.kind === 'create')).toBe(
			false
		);
	});

	it('takes a title for a name even where nothing can be asked', () => {
		expect(enter('Come Home Inn', { ask: false })).toBe('create');
	});

	it('forgives a slip in a command word, and never takes an entry’s name for one', () => {
		expect(enter('impsotazioni')).toBe('go:nav-settings');
		expect(enter('setings')).toBe('go:nav-settings');
		// An entry by a name one slip from a command word is the entry.
		const regole = { id: 'regola', name: 'Regola', aliases: [] };
		expect(enter('regola', { entries: [regole] })).toBe('open:regola');
		// Too short to guess at.
		expect(enter('tmea')).toBe('create');
	});

	it('goes by how a name begins on one letter, never by a command’s other words', () => {
		const listed = (text: string) => choose({ ...world, text }).rows.map(said);
		// "kanka" calls the import, and no name or page begins with k.
		expect(listed('k')).toEqual(['create', 'ask']);
		// "il Custode" and "Cairnmouth Harbour" are other names: "c" is Corvin, the Casa after its
		// article, then the pages.
		expect(listed('c')).toEqual(['open:corvin', 'open:casa', 'create', 'ask']);
		expect(enter('c')).toBe('open:corvin');
		expect(enter('i')).toBe('open:iselde');
	});

	it('creates nothing for a sentence while the Loremaster is off, and says how to turn him on', () => {
		const off = { ask: false, off: true };
		expect(enter('chi comanda il porto', off)).toBe('off');
		expect(enter('the port has no guards', off)).toBe('off');
		expect(enter('Lia Marsh?', off)).toBe('off');
		// A name is still a name, and what is there still opens.
		expect(enter('Lia Marsh', off)).toBe('create');
		expect(enter('Come Home Inn', off)).toBe('create');
		expect(enter('mara', off)).toBe('open:mara');
		expect(enter('chi è Mara', off)).toBe('open:mara');
		expect(enter('mappa', off)).toBe('go:nav-map');
	});

	it('does nothing with nothing typed', () => {
		expect(enter('   ')).toBe('nothing');
	});

	it('takes the line the GM keeps choosing for words of that shape, and only that', () => {
		const memory: Memory = new Map();
		const pick = (text: string) => {
			const chosen = choose({ ...world, memory, text });
			remember(memory, chosen.shape, 'ask', chosen.rows[chosen.suggested].kind);
		};
		pick('faro');
		expect(enter('faro', { memory })).toBe('create');
		pick('nebbia');
		expect(enter('brannoc', { memory })).toBe('ask');
		// Other shapes keep their own answer.
		expect(enter('old lighthouse keeper', { memory })).toBe('create');
		expect(enter('mara', { memory })).toBe('open:mara');
		// Going back to the suggested line forgets it.
		const chosen = choose({ ...world, memory, text: 'faro' });
		remember(memory, chosen.shape, 'create', chosen.rows[chosen.suggested].kind);
		expect(enter('faro', { memory })).toBe('create');
	});
});
