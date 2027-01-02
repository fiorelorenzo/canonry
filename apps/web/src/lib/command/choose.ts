/**
 * The one field's list for the words typed, and which line Enter does (LOR-2256). It knows no
 * page and draws nothing: it takes the names that can be opened, the commands that can be run,
 * and whether these words may make something or be asked, so any set of commands can use it.
 */
import { asksSomething, isQuestion, isTitle } from './intent.ts';
import { CLOSE, EXACT, INSIDE, STARTS, WORDS, fold, mistyped, said, strength } from './match.ts';
import { learned, type Memory } from './memory.ts';

export interface Named {
	id: string;
	name: string;
	aliases: readonly string[];
}

export interface Command {
	id: string;
	label: string;
	/** Other words that call it. */
	keywords: readonly string[];
	/** Offered with nothing typed. */
	browse?: boolean;
}

export type Choice =
	| { kind: 'open'; id: string }
	| { kind: 'command'; id: string }
	| { kind: 'create' }
	| { kind: 'ask' }
	/** The Loremaster is off: what Enter says instead of asking him. */
	| { kind: 'off' };

export type ChoiceKind = Choice['kind'];

export interface Chosen {
	/** As the list shows them: what can be opened, then commands, then create, then ask. */
	rows: Choice[];
	/** The line the words call for; `-1` when there is none. */
	suggested: number;
	/** The line Enter does before the GM moves: `suggested`, unless they keep choosing another. */
	selected: number;
	/** What kind of typing this is, for what the GM keeps choosing. */
	shape: string;
}

const MOST_NAMES = 5;
const MOST_COMMANDS = 4;

/** A name in the middle of a sentence, for where nothing can be asked. */
const NAMED_IN = 5;

/** A verb before a name or a command: "apri la mappa", "fammi vedere mara". */
const SEEING =
	/^(?:apri|mostra(?:mi)?|fammi vedere|vedi|vai(?: a(?:l|lla|lle|gli|i|llo)?| all')?|open|go to|see|show(?: me)?)(?: |(?<='))(?:(?:the|il|la|le|lo|i|gli) |l')?/i;
/** Verbs that only a command takes an object after: "cambia tema", "crea un nuovo mondo". */
const DOING =
	/^(?:cambia|modifica|gestisci|crea|aggiungi|change|switch|edit|manage|create|add) (?:(?:the|il|la|le|lo|i|gli|un|una|uno|a|an) |l')?/i;
/** A title before an entry's name: "sig. Wrenn". */
const HONORIFIC = /^(?:sig\.?|signora?|mr\.?|mrs\.?|messer|ser|lord|lady) /i;
/** What goes on with a name, rather than saying something of it. */
const NAME_PARTICLE = /^(?:di|del|della|dei|delle|de|da|of|the|von|il|la|lo)$/;

/** Where `typed` says an entry by name: its whole name, or a name's first word written as one. */
function mentions(typed: string, entries: readonly Named[]): { id: string; end: number }[] {
	const said = ` ${fold(typed)} `;
	const found: { id: string; end: number }[] = [];
	for (const entry of entries) {
		for (const label of [entry.name, ...entry.aliases]) {
			const whole = fold(label).replace(/^(the|il|la|lo) /, '');
			const first = label.split(' ')[0];
			const byWhole = said.includes(` ${whole} `);
			const byFirst =
				/^\p{Lu}.{2,}/u.test(first) &&
				!/^(the|il|la|lo)$/i.test(first) &&
				` ${typed} `.includes(` ${first} `);
			if (!byWhole && !byFirst) continue;
			const key = byWhole ? whole : fold(first);
			found.push({ id: entry.id, end: said.indexOf(` ${key} `) + key.length });
			break;
		}
	}
	return found;
}

/** Something said of an entry, or of two: "Aldric mente", "Mara e Aldric". */
function saysOf(typed: string, named: { end: number }[]): boolean {
	if (named.length > 1) return true;
	if (named.length === 0) return false;
	// `end` counts the leading space of the padded text, so this starts after the name's space.
	const next = typed.replace(/\s+/g, ' ').slice(named[0].end).trim().split(' ')[0];
	return next !== '' && /^\p{Ll}/u.test(next) && !NAME_PARTICLE.test(next);
}

function bestStrength(typed: string, labels: readonly string[]): number | null {
	let best: number | null = null;
	for (const label of labels) {
		const found = strength(typed, label);
		if (found !== null && (best === null || found < best)) best = found;
	}
	return best;
}

function ranked<T>(
	items: readonly T[],
	score: (item: T) => number | null,
	length: (item: T) => number
) {
	const found: { item: T; score: number }[] = [];
	for (const item of items) {
		const value = score(item);
		if (value !== null) found.push({ item, score: value });
	}
	return found.sort((a, b) => a.score - b.score || length(a.item) - length(b.item));
}

export function choose(input: {
	text: string;
	entries: readonly Named[];
	commands: readonly Command[];
	/** These words may make something new by this name. */
	create: boolean;
	/** They may be asked. */
	ask: boolean;
	/** They would be, but the world's writing is off: a sentence then creates nothing. */
	off?: boolean;
	memory?: Memory;
}): Chosen {
	const text = input.text.trim();
	if (!text) return { rows: [], suggested: -1, selected: -1, shape: '' };

	// One letter says how a name begins and nothing more: no other names, no other words.
	const letter = text.length === 1;
	const named = (words: string) =>
		ranked(
			input.entries,
			(entry) => {
				if (!letter) return bestStrength(words, [entry.name, ...entry.aliases]);
				const found = strength(words, entry.name);
				return found !== null && found <= STARTS ? found : null;
			},
			(entry) => entry.name.length
		);
	/** Words of the entries' names, which are never taken for a command mistyped. */
	const nameWords = new Set(
		input.entries.flatMap((entry) =>
			[entry.name, ...entry.aliases].flatMap((name) => fold(name).split(' '))
		)
	);
	const called = (words: string) =>
		ranked(
			input.commands,
			(command) => {
				if (letter) {
					const begun = strength(words, command.label);
					return begun !== null && begun <= STARTS ? begun : null;
				}
				const labels = [command.label, ...command.keywords];
				const found = bestStrength(said(words), labels.map(said));
				// No middle of a word: a command is called by its start, or mistyped whole.
				if (found !== null && found <= WORDS) return found;
				return labels.some((label) => mistyped(words, label, nameWords)) ? CLOSE : null;
			},
			(command) => command.label.length
		);

	let found = named(text);
	let commandsFound = called(text);
	// "apri la mappa", "cambia tema", "sig. Wrenn": what is left after the verb or the title,
	// when it is something there.
	let led = false;
	if (found.length === 0 && commandsFound.length === 0) {
		for (const [lead, opens] of [
			[SEEING, true],
			[DOING, false],
			[HONORIFIC, true]
		] as const) {
			const rest = text.replace(lead, '');
			if (rest === text || !rest) continue;
			const names = opens ? named(rest).filter((entry) => entry.score <= WORDS) : [];
			const commands = lead === HONORIFIC ? [] : called(rest);
			if (names.length === 0 && commands.length === 0) continue;
			[found, commandsFound, led] = [names, commands, true];
			break;
		}
	}

	const inside = mentions(text, input.entries);
	// A title no entry is said in is a name, whatever words it is made of.
	const title = isTitle(text) && inside.length === 0;
	const whole = found.some((entry) => entry.score !== INSIDE);
	const asks = !led && !title && (asksSomething(text) || (!whole && saysOf(text, inside)));

	if (asks) {
		for (const { id } of inside) {
			if (found.some((entry) => entry.item.id === id)) continue;
			found.push({ item: input.entries.find((entry) => entry.id === id)!, score: NAMED_IN });
		}
	}
	const names = found.slice(0, MOST_NAMES);
	const commands = commandsFound.slice(0, MOST_COMMANDS);

	const rows: Choice[] = [
		...names.map(({ item }) => ({ kind: 'open' as const, id: item.id })),
		...commands.map(({ item }) => ({ kind: 'command' as const, id: item.id }))
	];
	const createAt =
		input.create && names[0]?.score !== EXACT && (isTitle(text) || !isQuestion(text))
			? rows.push({ kind: 'create' }) - 1
			: -1;
	const askAt = input.ask ? rows.push({ kind: 'ask' }) - 1 : -1;
	// A question mark is a question even where the words read as a name.
	const questioned = text.includes('?');
	const offAt = input.off && (asks || questioned) ? rows.push({ kind: 'off' }) - 1 : -1;

	const name = names[0]?.score ?? null;
	const command = commands[0]?.score ?? null;
	const commandAt = command === null ? -1 : names.length;
	const strong = name !== null && (name === STARTS || name === WORDS || name === CLOSE);

	let suggested: number;
	if (questioned && askAt !== -1) suggested = askAt;
	else if (questioned && offAt !== -1) suggested = offAt;
	else if (name === EXACT) suggested = 0;
	else if (command === EXACT) suggested = commandAt;
	else if (asks && askAt !== -1) suggested = askAt;
	else if (strong || (led && name !== null)) suggested = 0;
	else if (command === STARTS || command === WORDS || command === CLOSE) suggested = commandAt;
	else if (name === NAMED_IN) suggested = 0;
	else if (offAt !== -1) suggested = offAt;
	else if (!asks && createAt !== -1) suggested = createAt;
	else if (askAt !== -1) suggested = askAt;
	else suggested = name === INSIDE || createAt === -1 ? Math.min(0, rows.length - 1) : createAt;
	if (rows.length === 0) suggested = -1;

	const shape = [
		Math.min(text.split(/\s+/).length, 4),
		asks ? 'asks' : 'names',
		name === null ? 'new' : name === EXACT ? 'exact' : 'partly'
	].join(':');
	// What was usually picked for this shape never makes an entry out of a question.
	const usual = input.memory && !(questioned && offAt !== -1) ? learned(input.memory, shape) : null;
	const usualAt = usual ? rows.findIndex((row) => row.kind === usual) : -1;

	return { rows, suggested, selected: usualAt === -1 ? suggested : usualAt, shape };
}
