/**
 * What the words typed at the desk mean (LOR-2283), in Italian and English, decided by rules and
 * never by a model. A bare word only finds. A command is a sentence with its verb first, and
 * what Enter would do is the first row. Moves toward privacy run at once; `asks` names the ones
 * toward exposure or spending, which are confirmed first.
 */
import {
	allTables,
	listFor,
	mixedNames,
	fromList,
	nameLists,
	parseDice,
	type Advantage,
	type Dice,
	type RandomTable
} from '#lib/desk/dice.ts';
import { find, findRules, terms, type Found } from '#lib/desk/find.ts';
import {
	hiddenSentences,
	neighbours,
	wordsOf,
	type IndexedEntry,
	type WorldIndex
} from '#lib/desk/world.ts';
import { saysSomething } from './intent.ts';
import { CLOSE, EXACT, STARTS, WORDS, fold, mistyped, strength } from './match.ts';

export type Look = 'players' | 'place';

export type Intent =
	| { kind: 'open'; id: string; by: Found['by']; said: string; look?: Look }
	| { kind: 'rule'; pageId: string; title: string; answer: string }
	| { kind: 'table'; table: RandomTable }
	| { kind: 'note'; text: string; aboutId: string | null }
	| { kind: 'go'; placeId: string }
	| { kind: 'here'; id: string; present: boolean }
	| { kind: 'gone'; name: string }
	| { kind: 'reveal'; id: string; sentence: string | null }
	| { kind: 'hide'; id: string }
	| { kind: 'name'; name: string; about: string }
	| { kind: 'person'; name: string; role: string }
	| { kind: 'lorePerson'; role: string }
	/** A question for the Loremaster, the last choice of anything typed. */
	| { kind: 'ask'; question: string }
	/** A place that is not in the world yet, proposed inside the one the party is at. */
	| { kind: 'newPlace'; name: string }
	| { kind: 'turns'; order: { name: string; score: number }[] }
	| { kind: 'turnsOpen' }
	| { kind: 'next' }
	| { kind: 'turnsEnd' }
	| { kind: 'roll'; dice: Dice; advantage: Advantage; label: string }
	| { kind: 'sound'; placeId: string }
	| { kind: 'soundCreate'; placeId: string }
	| { kind: 'hush' }
	| { kind: 'volume'; step: 1 | -1 }
	| { kind: 'time'; words: string }
	| { kind: 'mark'; label: string }
	| { kind: 'record' }
	| { kind: 'pause' }
	| { kind: 'resume' }
	| { kind: 'cover'; on: boolean }
	| { kind: 'undo' }
	| { kind: 'close' }
	| { kind: 'help' }
	| { kind: 'hidden' }
	| { kind: 'who' }
	| { kind: 'lastTime' }
	/** Nothing to do, said instead of a guess. */
	| {
			kind: 'none';
			why:
				| 'nobody'
				| 'noPlace'
				| 'noSentence'
				| 'known'
				| 'onlyYou'
				| 'noNames'
				| 'noTurns'
				| 'covered'
				/** Two fit: the GM picks. */
				| 'which';
			text: string;
	  };

export type IntentKind = Intent['kind'];

/** The rows that are confirmed before anything happens: they expose or spend. */
export function asks(intent: Intent): boolean {
	if (intent.kind === 'cover') return !intent.on;
	return ['reveal', 'lorePerson', 'soundCreate', 'record', 'resume', 'close'].includes(intent.kind);
}

export interface DeskScene {
	placeId: string | null;
	previousPlaceId: string | null;
	/** Entry ids of who is in the room. */
	present: readonly string[];
	/** Names of the people made up tonight who are in the room. */
	made: readonly string[];
	/** Turn order is open. */
	turns: boolean;
	/** `none`: recording is not switched on for this stack. */
	recording: 'none' | 'off' | 'on' | 'paused';
	/** The screen is covered: players can see it. */
	safe: boolean;
	/** The Loremaster writes in this world. */
	ai: boolean;
	/** Moves on each name or person kept, so the next ones are others. */
	seed: number;
}

const ARTICLES = new Set("il lo la l' i gli le un uno una un' the a an".split(' '));
const PREPOSITIONS = new Set(
	"a al allo alla ai agli alle all' in nel nello nella nell' nei nelle verso da dal dalla to at in into the".split(
		' '
	)
);

interface Words {
	raw: string[];
	folded: string[];
}

/** The words typed, with an elided article or preposition as a word of its own. */
function split(text: string): Words {
	const raw = text
		.replace(/’/g, "'")
		.replace(/\b(l|un|all|nell|dell)'(?=\p{L})/giu, "$1' ")
		.split(/\s+/)
		.filter(Boolean);
	return { raw, folded: raw.map(fold) };
}

/** Every way of saying each verb, folded. Longer phrases are tried first. */
const VERBS = {
	noteHard: ['registra nota che', 'registra nota', 'prendi nota che', 'prendi nota'],
	note: ['nota', 'n', 'note', 'appunto'],
	thread: ['promessa', 'domanda', 'promise', 'question'],
	go: [
		'andiamo',
		'andate',
		'vai',
		'siamo',
		'entriamo',
		'torniamo',
		'si va',
		'ci spostiamo',
		'arriviamo',
		'go to',
		'we go to',
		"let's go to",
		'lets go to',
		'we are',
		"we're",
		'head to',
		'move to',
		'we enter'
	],
	enter: [
		'arriva',
		'arrivano',
		'entra',
		'entrano',
		'aggiungi',
		'enter',
		'enters',
		'add',
		'here comes',
		'+'
	],
	out: ['esce', 'exit', 'leave', 'via', '-'],
	reveal: ['rivela che', 'svela che', 'rivela', 'svela', 'reveal that', 'reveal'],
	hide: ['nascondi', 'hide'],
	name: ['nome', 'nomi', 'name', 'names'],
	person: ['nuovo png', 'new npc', 'png', 'npc', 'improvvisa', 'improvise', 'inventa'],
	place: ['nuovo posto', 'nuovo luogo', 'new place'],
	turns: ['turni', 'iniziativa', 'combattimento', 'initiative', 'turns', 'combat', 'fight'],
	table: ['tabella', 'table', 'roll on', 'tira su', 'tira', 'roll'],
	sound: ['suono', 'suoni', 'musica', 'ambiente', 'sound', 'sounds', 'music', 'ambience'],
	time: ['passano', 'passa', 'pass', 'passed'],
	mark: ['segna', 'mark', 'bookmark'],
	rule: [
		'quanto costa',
		'how much is',
		'how much for',
		'regola',
		'regole',
		'prezzo',
		'rule',
		'rules',
		'price'
	]
} as const;

type Verb = keyof typeof VERBS;

const PHRASES = (Object.entries(VERBS) as [Verb, readonly string[]][])
	.flatMap(([verb, phrases]) => phrases.map((phrase) => ({ verb, words: phrase.split(' ') })))
	.sort((a, b) => b.words.length - a.words.length);

/** Commands with nothing after them. */
const WHOLE: [Intent, string[]][] = [
	[{ kind: 'next' }, ['prossimo', 'avanti', 'next', '.']],
	[
		{ kind: 'turnsEnd' },
		[
			'fine combattimento',
			'fine turni',
			'fine iniziativa',
			'end combat',
			'end turns',
			'end initiative'
		]
	],
	[
		{ kind: 'hush' },
		[
			'silenzio',
			'stop',
			'zitti',
			'basta musica',
			'ferma i suoni',
			'stop suono',
			'quiet',
			'silence',
			'hush',
			'stop music',
			'stop sound'
		]
	],
	[{ kind: 'volume', step: -1 }, ['piu piano', 'abbassa', 'quieter', 'lower', 'volume giu']],
	[{ kind: 'volume', step: 1 }, ['piu forte', 'alza', 'louder', 'volume su']],
	[{ kind: 'record' }, ['registra', 'record', 'start recording']],
	[{ kind: 'pause' }, ['pausa', 'fuori onda', 'pause', 'off the record', 'pausa caffe', 'break']],
	[{ kind: 'resume' }, ['riprendi', 'resume']],
	[{ kind: 'cover', on: true }, ['copri', 'schermo sicuro', 'cover', 'safe screen', 'hide screen']],
	[{ kind: 'cover', on: false }, ['scopri', 'uncover', 'show all']],
	[{ kind: 'undo' }, ['annulla', 'undo']],
	[
		{ kind: 'close' },
		[
			'chiudi',
			'chiudi la sessione',
			'chiudi sessione',
			'fine sessione',
			'chiudi la serata',
			'chiudi serata',
			'fine serata',
			'end',
			'end session',
			'end the session',
			'close the session',
			'end evening',
			'end the evening',
			'close the evening'
		]
	],
	[{ kind: 'help' }, ['aiuto', 'help', '?']],
	[
		{ kind: 'hidden' },
		['segreti', 'segreti qui', 'secrets', 'secrets here', 'cosa e nascosto', 'what is hidden']
	],
	[{ kind: 'who' }, ["chi c'e qui", 'chi e qui', "chi c'e", "who's here", 'who is here']],
	[{ kind: 'lastTime' }, ['dove eravamo', 'ultima volta', 'where were we', 'last time']],
	[
		{ kind: 'time', words: '' },
		[
			'e notte',
			'e giorno',
			'e sera',
			'e mattina',
			"e l' alba",
			"e l'alba",
			'e il tramonto',
			'e mezzogiorno',
			'e mezzanotte',
			'il giorno dopo',
			'la mattina dopo',
			'it is night',
			"it's night",
			'it is morning',
			'nightfall',
			'dawn',
			'the next day',
			'next morning'
		]
	]
];

const WHOLE_BY_WORDS = new Map(
	WHOLE.flatMap(([intent, phrases]) => phrases.map((phrase) => [phrase, intent] as const))
);

/** The first word of every verb and command: one typed right is never taken for another. */
const COMMAND_WORDS = new Set([
	...PHRASES.map((phrase) => phrase.words[0]),
	...[...WHOLE_BY_WORDS.keys()].map((one) => one.split(' ')[0])
]);

const EVERY_VERB_WORD = [
	...PHRASES.map((phrase) => phrase.words.join(' ')),
	...WHOLE_BY_WORDS.keys()
].filter((phrase) => phrase.length >= 5);

/** The verb or command mistyped, as it should have been typed; names are never slips. */
function forgive(folded: string[], known: ReadonlySet<string>): string[] {
	if (!folded.length || known.has(folded[0]) || COMMAND_WORDS.has(folded[0])) return folded;
	for (const phrase of EVERY_VERB_WORD) {
		const parts = phrase.split(' ').length;
		const typed = folded.slice(0, parts).join(' ');
		if (typed === phrase) return folded;
		if (parts <= folded.length && mistyped(typed, phrase, known)) {
			return [...phrase.split(' '), ...folded.slice(parts)];
		}
	}
	return folded;
}

const KNOWN = new WeakMap<WorldIndex, Set<string>>();

/** Every word of every name. */
function nameWords(index: WorldIndex): Set<string> {
	let words = KNOWN.get(index);
	if (!words) {
		words = new Set(
			index.entries.flatMap((entry) =>
				[entry.name, ...entry.aliases].flatMap((name) => fold(name).split(' '))
			)
		);
		KNOWN.set(index, words);
	}
	return words;
}

const HONORIFICS = new Set(
	'madre padre sir ser lady lord capitano captain mother father frate suor don messer dama re regina king queen casa house della delle degli the del dei'.split(
		' '
	)
);

/** The entries a sentence names, the surest first: a whole name, or a word of one. */
export function namedIn(index: WorldIndex, text: string, scene: DeskScene): IndexedEntry[] {
	const said = `${wordsOf(text)} `;
	const found: { entry: IndexedEntry; score: number }[] = [];
	for (const entry of index.entries) {
		if (entry.kind === 'session') continue;
		let score = 0;
		for (const label of entry.labelWords) {
			const words = label.trim();
			if (!words) continue;
			if (said.includes(` ${words} `)) score = Math.max(score, 3 + words.length / 100);
			else if (
				words
					.split(' ')
					.some((word) => word.length >= 4 && !HONORIFICS.has(word) && said.includes(` ${word} `))
			) {
				score = Math.max(score, 2);
			}
		}
		if (!score) continue;
		if (scene.present.includes(entry.id) || scene.placeId === entry.id) score += 0.5;
		found.push({ entry, score });
	}
	found.sort((a, b) => b.score - a.score);
	const best = found[0]?.score ?? 0;
	return found
		.filter((one) => one.score > best - 1)
		.slice(0, 3)
		.map((one) => one.entry);
}

const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

function notesFor(index: WorldIndex, text: string, scene: DeskScene): Intent[] {
	const about = scene.safe ? [] : namedIn(index, text, scene);
	const note = capitalized(text.trim());
	return [
		...about.map((entry) => ({ kind: 'note' as const, text: note, aboutId: entry.id })),
		{ kind: 'note', text: note, aboutId: null }
	];
}

function near(scene: DeskScene): Set<string> {
	return new Set([...scene.present, ...(scene.placeId ? [scene.placeId] : [])]);
}

/** What a verb's object names: by name, or by what somebody is. Who is in the room comes first,
 * then the world, where a name said in full is the one meant. */
function objects(
	index: WorldIndex,
	query: string,
	scene: DeskScene,
	kind?: (entry: IndexedEntry) => boolean
): Found[] {
	if (!query) return [];
	const found = find(index, query, { safe: scene.safe, near: near(scene), kind, limit: 8 });
	const named = found.filter((one) => one.by !== 'text');
	const room = named.filter(
		(one) => one.by === 'name' && one.score <= WORDS && scene.present.includes(one.entry.id)
	);
	if (room.length) return room;
	const exact = named.filter((one) => strength(query, one.entry.name) === EXACT);
	return exact.length ? exact : named.slice(0, 5);
}

/** The names that fit what was typed as a name. */
const fitting = (found: Found[]) => found.filter((one) => one.by === 'name' && one.score <= WORDS);

/** Two fit: nothing runs on Enter until the GM picks one. */
function which(found: Found[], rows: Intent[]): Intent[] {
	const fit = fitting(found);
	if (fit.length < 2) return rows;
	const names = fit.map((one) => one.entry.name).join(', ');
	return [{ kind: 'none', why: 'which', text: names }, ...rows];
}

const opened = (found: Found[], look?: Look): Intent[] =>
	found.map((one) => ({ kind: 'open', id: one.entry.id, by: one.by, said: one.said, look }));

const trim = (words: string[], folded: string[], drop: ReadonlySet<string>) => {
	let from = 0;
	while (from < folded.length - 1 && drop.has(folded[from])) from++;
	return { raw: words.slice(from), folded: folded.slice(from) };
};

function diceOf(folded: string[]): Intent | null {
	let words = folded[0] === 'tira' || folded[0] === 'roll' ? folded.slice(1) : folded;
	let advantage: Advantage = 'none';
	words = words.filter((word) => {
		if (word === 'vantaggio' || word === 'advantage') advantage = 'advantage';
		else if (word === 'svantaggio' || word === 'disadvantage') advantage = 'disadvantage';
		else return word !== 'con' && word !== 'with';
		return false;
	});
	if (!words.length) return null;
	// "2d6 + 3" typed with spaces is one expression.
	let expression = words[0];
	let used = 1;
	while (used < words.length && /^[+-]\d*$|^\d+$/.test(words[used])) expression += words[used++];
	const dice = parseDice(expression);
	if (!dice) return null;
	return { kind: 'roll', dice, advantage, label: words.slice(used).join(' ') };
}

/** "tira percezione +5": one d20 with its bonus, named. */
function checkOf(rest: Words): Intent | null {
	const found = /^(.+?)\s*([+-])\s*(\d{1,2})$/.exec(rest.raw.join(' '));
	if (!found) return null;
	return {
		kind: 'roll',
		dice: { count: 1, sides: 20, plus: Number(`${found[2]}${found[3]}`) },
		advantage: 'none',
		label: found[1].trim()
	};
}

/** "Mara 17, Iselde 12", commas or not. Where two fit one of the names, a row for each. */
function turnsOf(index: WorldIndex, text: string, scene: DeskScene): Intent[] {
	let orders: { name: string; score: number }[][] = [[]];
	let asked: string[] = [];
	for (const match of text.matchAll(/([^\d,;]+?)\s*(\d{1,3})(?=$|[\s,;])/g)) {
		const typed = match[1].replace(/^[\s:]+|[\s:]+$/g, '');
		if (!typed) continue;
		const made = scene.made.filter((one) => {
			const value = strength(typed, one);
			return value !== null && value <= WORDS;
		});
		const known = fitting(objects(index, typed, scene, (entry) => entry.kind === 'character'));
		let names = made.length ? made : known.map((one) => one.entry.name);
		if (!names.length) names = [capitalized(typed)];
		// One choice at a time is asked; a second doubtful name takes its first.
		if (names.length > 1 && orders.length === 1) asked = names;
		else names = names.slice(0, 1);
		orders = orders.flatMap((order) =>
			names.map((name) => [...order, { name, score: Number(match[2]) }])
		);
	}
	if (!orders[0].length) return [];
	const rows: Intent[] = orders.slice(0, 5).map((order) => ({ kind: 'turns', order }));
	return asked.length ? [{ kind: 'none', why: 'which', text: asked.join(', ') }, ...rows] : rows;
}

function matchingTables(index: WorldIndex, query: string): RandomTable[] {
	const words = terms(query);
	if (!words.length) return [];
	return allTables(index.world.rules).filter((table) => {
		const title = wordsOf(table.title);
		return words.every((word) => title.includes(` ${word}`));
	});
}

const NAME_COUNT = 5;

/** Names ready to use, from the GM's lists or, for people, from the parts of the world's own. */
function namesFor(index: WorldIndex, about: string, scene: DeskScene): Intent[] {
	const lists = nameLists(index.world.rules);
	const asked = listFor(lists, about);
	const person = !about || /^(?:persona|persone|person|people|png|npc)$/.test(fold(about));
	const list = asked ?? (person ? (listFor(lists, 'person') ?? lists[0] ?? null) : null);
	const names = list
		? fromList(list, NAME_COUNT, scene.seed)
		: person
			? mixedNames(
					index.entries.filter((entry) => entry.kind === 'character').map((entry) => entry.name),
					NAME_COUNT,
					scene.seed
				)
			: [];
	if (!names.length) return [{ kind: 'none', why: 'noNames', text: about }];
	return names.map((name) => ({ kind: 'name', name, about }));
}

function personFor(index: WorldIndex, role: string, scene: DeskScene): Intent[] {
	const named = namesFor(index, '', scene).find((row) => row.kind === 'name');
	const rows: Intent[] = [{ kind: 'person', name: named?.kind === 'name' ? named.name : '', role }];
	if (scene.ai) rows.push({ kind: 'lorePerson', role });
	return rows;
}

function revealRows(index: WorldIndex, entry: IndexedEntry): Intent {
	if (entry.onlyYou) return { kind: 'none', why: 'onlyYou', text: entry.name };
	if (entry.players === 'whole') return { kind: 'none', why: 'known', text: entry.name };
	return { kind: 'reveal', id: entry.id, sentence: null };
}

/** The hidden sentences that say these words, of the entries in front of the party first. */
function hiddenSaying(index: WorldIndex, text: string, scene: DeskScene): Intent[] {
	// Stems, so "strappato" finds "strappare".
	const words = terms(text).map((word) => (word.length >= 6 ? word.slice(0, -2) : word));
	if (!words.length || words.every((word) => word.length < 4)) return [];
	const close = near(scene);
	const order = [...index.entries].sort(
		(a, b) => Number(close.has(b.id)) - Number(close.has(a.id))
	);
	const found: Intent[] = [];
	for (const entry of order) {
		const named = entry.labelWords.join('');
		if (!words.some((word) => entry.textWords.includes(` ${word}`))) continue;
		for (const { sentence } of hiddenSentences(entry)) {
			const said = wordsOf(sentence);
			const hits = words.filter((word) => said.includes(` ${word}`)).length;
			const all = words.every((word) => said.includes(` ${word}`) || named.includes(` ${word}`));
			if (all && hits >= Math.min(2, words.length)) {
				found.push({ kind: 'reveal', id: entry.id, sentence });
			}
		}
		if (found.length >= 4) break;
	}
	return found.slice(0, 4);
}

function reveal(index: WorldIndex, rest: Words, sentenceOnly: boolean, scene: DeskScene): Intent[] {
	const object = rest.raw.join(' ');
	// The words a reveal would give are words players do not have.
	if (scene.safe) return [{ kind: 'none', why: 'covered', text: object }];
	if (!object) {
		const here = [...scene.present, ...(scene.placeId ? [scene.placeId] : [])]
			.map((id) => index.byId.get(id))
			.filter((entry) => entry !== undefined && !entry.onlyYou && entry.players !== 'whole');
		return here.map((entry) => ({ kind: 'reveal', id: entry!.id, sentence: null }));
	}
	if (!sentenceOnly) {
		const named = objects(
			index,
			object,
			{ ...scene, safe: false },
			(e) => e.kind !== 'session'
		).filter((one) => one.by === 'name');
		if (named.length) return named.slice(0, 4).map((one) => revealRows(index, one.entry));
	}
	const saying = hiddenSaying(index, object, scene);
	if (saying.length) return saying;
	return [{ kind: 'none', why: 'noSentence', text: object }, ...notesFor(index, object, scene)];
}

function goTo(index: WorldIndex, rest: Words, scene: DeskScene): Intent[] {
	const object = trim(rest.raw, rest.folded, PREPOSITIONS);
	// "andiamo a", with the place still to type, names nothing yet.
	const name = object.folded.every((word) => PREPOSITIONS.has(word)) ? '' : object.raw.join(' ');
	const isPlace = (entry: IndexedEntry) => entry.kind === 'place';
	if (!name) {
		const around = scene.placeId
			? neighbours(index, scene.placeId).filter((entry) => isPlace(entry))
			: [];
		const back = scene.previousPlaceId ? index.byId.get(scene.previousPlaceId) : undefined;
		const places = new Set([...(back ? [back] : []), ...around, ...index.entries.filter(isPlace)]);
		return [...places]
			.filter((entry) => entry.id !== scene.placeId)
			.slice(0, 5)
			.map((entry) => ({ kind: 'go', placeId: entry.id }));
	}
	const places = objects(index, name, scene, isPlace);
	if (places.length) {
		return which(
			places,
			places.map((one) => ({ kind: 'go', placeId: one.entry.id }))
		);
	}
	return [
		{ kind: 'none', why: 'noPlace', text: name },
		...opened(find(index, name, { safe: scene.safe }))
	];
}

function arrive(index: WorldIndex, rest: Words, scene: DeskScene): Intent[] {
	const object = trim(rest.raw, rest.folded, PREPOSITIONS);
	const name = object.raw.join(' ');
	if (!name) return [];
	const found = objects(index, name, scene, (e) => e.kind !== 'session');
	const rows: Intent[] = found.map((one) =>
		one.entry.kind === 'place'
			? { kind: 'go', placeId: one.entry.id }
			: { kind: 'here', id: one.entry.id, present: true }
	);
	// Nobody by that name: somebody new, made up on the spot. "Iselde" is never a second person
	// beside "Iselde Wrenn", nor beside somebody made up tonight.
	const made = scene.made.some((one) => strength(name, one) !== null);
	if (!made && !found.some((one) => one.score <= CLOSE) && !scene.safe) {
		rows.push({ kind: 'person', name: capitalized(name), role: '' });
	}
	return which(found, rows);
}

function leave(index: WorldIndex, name: string, scene: DeskScene): Intent[] {
	if (!name) return [];
	const made = scene.made.filter((one) => strength(name, one) !== null);
	const found = objects(index, name, scene, (entry) => scene.present.includes(entry.id));
	const rows: Intent[] = [
		...found.map((one) => ({ kind: 'here' as const, id: one.entry.id, present: false })),
		...made.map((one) => ({ kind: 'gone' as const, name: one }))
	];
	return rows.length ? which(found, rows) : [{ kind: 'none', why: 'nobody', text: name }];
}

/** "aldric se ne va": who, then the verb. */
const LEAVING = /^(.+?)\s+(?:se ne va|se ne vanno|esce|escono|va via|leaves|exits|goes)$/i;

/** "sennah: deve soldi": what follows is a note about who is before the colon. */
const ABOUT = /^([^:]{2,40}):\s*(\S.*)$/;

const QUESTIONS: [RegExp, Look | undefined][] = [
	[/^(?:cosa |che )?sanno (?:di |della |del |dell' |di un |su |sul |sulla )?(.+?)\??$/, 'players'],
	[
		/^(?:what do (?:they|the players) know (?:about|of) |do they know (?:about )?)(.+?)\??$/,
		'players'
	],
	[/^(?:dov'e|dove e|dov' e|where is|where's) (.+?)\??$/, 'place'],
	[/^(?:chi e|chi era|who is|who's|who was|chi conosce) (.+?)\??$/, undefined]
];

function command(index: WorldIndex, text: string, scene: DeskScene): Intent[] | null {
	const typed = split(text);
	const known = nameWords(index);
	const folded = forgive(typed.folded, known);
	const whole = WHOLE_BY_WORDS.get(folded.join(' '));
	if (whole) {
		if (whole.kind === 'time') return [{ kind: 'time', words: text.trim() }];
		if (['record', 'pause', 'resume'].includes(whole.kind) && scene.recording === 'none')
			return null;
		if ((whole.kind === 'next' || whole.kind === 'turnsEnd') && !scene.turns) {
			return [{ kind: 'none', why: 'noTurns', text: '' }];
		}
		return [whole];
	}

	const dice = diceOf(folded);
	if (dice) return [dice];

	const line = typed.raw.join(' ');
	const leaving = LEAVING.exec(line);
	if (leaving) return leave(index, leaving[1], scene);

	const phrase = PHRASES.find(
		(one) => one.words.length <= folded.length && one.words.every((word, i) => word === folded[i])
	);
	// "+2 ore": the quickest way to move the time on, by thumb too.
	if (/^\+\s*\d{1,3}\s*(?:h|ore|ora|giorni|giorno|g|minuti|min|hours?|days?)$/i.test(line)) {
		return [{ kind: 'time', words: text.trim() }];
	}
	// "+corvin" and "-corvin" with no space.
	const glued = /^([+-])(\p{L}.*)$/u.exec(line);
	if (glued) {
		const rest = split(glued[2]);
		return glued[1] === '+' ? arrive(index, rest, scene) : leave(index, glued[2], scene);
	}

	if (!phrase) return null;
	const rest: Words = {
		raw: typed.raw.slice(phrase.words.length),
		folded: folded.slice(phrase.words.length)
	};
	const object = rest.raw.join(' ');
	// A verb alone that takes an object is a word being typed: it finds.
	const alone = rest.raw.length === 0;

	switch (phrase.verb) {
		case 'noteHard':
		case 'note':
			return alone ? null : notesFor(index, object, scene);
		case 'thread':
			return alone ? null : notesFor(index, `${capitalized(typed.raw[0])}: ${object}`, scene);
		case 'go':
			return alone && folded.length === 1 && known.has(folded[0]) ? null : goTo(index, rest, scene);
		case 'enter':
			return alone ? null : arrive(index, rest, scene);
		case 'out': {
			if (alone) return null;
			const left = leave(index, object, scene);
			// "via" is also the first word of a street, which is there to be found.
			return phrase.words[0] === 'via' && left[0].kind === 'none' ? null : left;
		}
		case 'reveal':
			return reveal(
				index,
				trim(rest.raw, rest.folded, new Set(['che', 'that'])),
				phrase.words.length > 1,
				scene
			);
		case 'hide': {
			if (alone) return null;
			const found = objects(index, object, scene, (e) => e.players !== 'none');
			return found.length
				? which(
						found,
						found.map((one) => ({ kind: 'hide', id: one.entry.id }))
					)
				: [{ kind: 'none', why: 'nobody', text: object }];
		}
		case 'name':
			return namesFor(index, object, scene);
		case 'place':
			return alone || !scene.placeId ? null : [{ kind: 'newPlace', name: capitalized(object) }];
		case 'person':
			return personFor(index, trim(rest.raw, rest.folded, ARTICLES).raw.join(' '), scene);
		case 'turns': {
			if (alone) return [{ kind: 'turnsOpen' }];
			const turns = turnsOf(index, object, scene);
			return turns.length ? turns : null;
		}
		case 'table': {
			if (alone) return null;
			const tables = matchingTables(index, object);
			if (tables.length) return tables.slice(0, 4).map((table) => ({ kind: 'table', table }));
			const check = checkOf(rest);
			return check ? [check] : null;
		}
		case 'sound': {
			const named = index.world.sounds
				.map((sound) => index.byId.get(sound.placeId))
				.filter((entry) => entry !== undefined)
				.filter((entry) => !object || strength(object, entry!.name) !== null)
				.map((entry) => ({ kind: 'sound' as const, placeId: entry!.id }));
			const here = scene.placeId;
			const has = index.world.sounds.some((sound) => sound.placeId === here);
			const make: Intent[] =
				here && scene.ai && !has ? [{ kind: 'soundCreate', placeId: here }] : [];
			const rows: Intent[] = [...named, ...make];
			return rows.length ? rows : null;
		}
		case 'time':
			return alone ? null : [{ kind: 'time', words: text.trim() }];
		case 'mark':
			return [{ kind: 'mark', label: object }];
		case 'rule': {
			if (alone) return null;
			const found = findRules(index, trim(rest.raw, rest.folded, ARTICLES).raw.join(' '), 4);
			return found.length
				? found.map((one) => ({
						kind: 'rule',
						pageId: one.pageId,
						title: one.title,
						answer: one.answer
					}))
				: [{ kind: 'none', why: 'nobody', text: object }];
		}
	}
}

/** What a bare word finds: entries, then rules and tables by name. */
function finds(index: WorldIndex, text: string, scene: DeskScene, look?: Look): Intent[] {
	const found = opened(find(index, text, { safe: scene.safe, near: near(scene) }), look);
	const rules = findRules(index, text, 2).map((one): Intent => ({
		kind: 'rule',
		pageId: one.pageId,
		title: one.title,
		answer: one.answer
	}));
	return [...found, ...rules];
}

/** A covered screen offers no row about an entry it cannot name. */
function drawable(index: WorldIndex, rows: Intent[], scene: DeskScene): Intent[] {
	if (!scene.safe) return rows;
	return rows.filter((row) => {
		const id = 'id' in row ? row.id : 'placeId' in row ? row.placeId : null;
		return !id || !!index.byId.get(id)?.name;
	});
}

/** "/" is the key that reaches the field: typed again, or pasted with the words, it is not
 * among them. */
export const withoutSlash = (text: string): string => text.replace(/^\s*\/+\s*/, '');

export function parseDesk(index: WorldIndex, input: string, scene: DeskScene): Intent[] {
	return drawable(index, rowsFor(index, input, scene), scene);
}

function rowsFor(index: WorldIndex, input: string, scene: DeskScene): Intent[] {
	// "nota: ..." is the verb "nota", never a word of the note.
	const text = withoutSlash(input)
		.trim()
		.replace(/^(nota|note|appunto)\s*:\s*/i, '$1 ');
	if (!text) return [];

	const folded = fold(text);
	for (const [pattern, look] of QUESTIONS) {
		const asked = pattern.exec(folded);
		if (!asked) continue;
		const found = finds(index, asked[1].replace(/^(?:il|lo|la|l'|the) /, ''), scene, look);
		if (found.length) return found;
	}

	const commanded = command(index, text, scene);
	if (commanded?.length) {
		// Words that are also the start of somebody's name, or several of a name's words, find
		// them first: nothing changes on Enter while a name fits. A single word from inside a
		// name leaves the command first, the entry one arrow away.
		const named = find(index, text, { safe: scene.safe }).filter(
			(one) => one.by === 'name' && one.score < CLOSE
		);
		const enough = text.includes(' ') ? WORDS : STARTS;
		if (named.some((one) => one.score <= enough)) return [...opened(named), ...commanded];
		return [...commanded, ...opened(named)];
	}

	const about = ABOUT.exec(text);
	if (about) {
		const who = objects(index, about[1], scene, (e) => e.kind !== 'session')[0];
		if (who) {
			return [
				{ kind: 'note', text: capitalized(about[2]), aboutId: who.entry.id },
				...finds(index, about[1], scene)
			];
		}
	}

	const found = finds(index, text, scene);
	const byName = find(index, text, { safe: scene.safe }).some(
		(one) => one.by === 'name' && one.score <= WORDS
	);
	if (!byName && saysSomething(text)) return [...notesFor(index, text, scene), ...found];
	if (found.length) return found;
	// Nothing is found: Enter does nothing, and the words can still be kept.
	return [{ kind: 'none', why: 'nobody', text }, ...notesFor(index, text, scene)];
}

/** With nothing typed: what is likely next. */
export function suggest(index: WorldIndex, scene: DeskScene): Intent[] {
	const rows: Intent[] = [];
	if (scene.turns) rows.push({ kind: 'next' });
	const hidden = scene.safe
		? undefined
		: scene.present
				.map((id) => index.byId.get(id))
				.find((entry) => entry && !entry.onlyYou && entry.players === 'none');
	if (hidden) rows.push({ kind: 'reveal', id: hidden.id, sentence: null });
	const place = scene.placeId
		? neighbours(index, scene.placeId).find((entry) => entry.kind === 'place')
		: undefined;
	if (place) rows.push({ kind: 'go', placeId: place.id });
	rows.push({ kind: 'mark', label: '' });
	return drawable(index, rows, scene);
}
