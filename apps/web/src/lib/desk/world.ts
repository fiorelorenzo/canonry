/**
 * The local copy of the world the desk runs on (LOR-2283), and its index. The table reads it
 * once, answers every find from it and goes on with it when the network drops.
 */
import { plainQuote, splitIntoSentences, splitSecretBlocks } from '@canonry/lang';
import { fold } from '#lib/command/match.ts';

export type Known = 'none' | 'part' | 'whole';

export interface DeskEntry {
	id: string;
	slug: string;
	name: string;
	aliases: string[];
	/** The shipped kind it is, or is under: `character`, `place`, `session`. */
	kind: string;
	/** Its own kind's key, for the word and the symbol. */
	type: string;
	onlyYou: boolean;
	body: string;
	coverId: string | null;
	players: Known;
	/** What the players call it and read of it, `null` while they have nothing. */
	playersName: string | null;
	playersText: string | null;
	/** The place of a session on the timeline. */
	ordinal: number | null;
}

/** A statement that ties two entries, worded from the first. */
export interface DeskTie {
	from: string;
	to: string;
	label: string;
	inverse: string;
	/** Read from a secret, so it is off a screen the players can see. */
	secret: boolean;
}

export interface DeskRulesPage {
	id: string;
	title: string;
	body: string;
}

export interface DeskSound {
	placeId: string;
	packId: string;
	layers: number;
}

export interface DeskWorld {
	entries: DeskEntry[];
	ties: DeskTie[];
	rules: DeskRulesPage[];
	sounds: DeskSound[];
}

/** A sentence of an entry the players do not have. */
export interface Hidden {
	entryId: string;
	text: string;
}

export interface IndexedEntry extends DeskEntry {
	/** The name and the other names, folded. */
	labels: string[];
	/** The words of the name and of each other name. */
	labelWords: string[];
	/** The line a card and a result show: the first words of the text outside every secret. */
	line: string;
	/** Folded words of the name and aliases, of the line and ties, and of the whole text. */
	roleWords: string;
	textWords: string;
}

export interface WorldIndex {
	world: DeskWorld;
	entries: IndexedEntry[];
	byId: Map<string, IndexedEntry>;
	bySlug: Map<string, IndexedEntry>;
	/** Both ends of every tie. */
	ties: Map<string, { other: string; label: string; secret: boolean }[]>;
}

/** Folded, with every run of punctuation one space, and a space before the first word. */
export function wordsOf(text: string): string {
	return ` ${fold(text)
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim()}`;
}

/** The text outside every fence, as plain lines without headings. */
export function openText(body: string): string {
	return splitSecretBlocks(body)
		.filter((segment) => segment.kind === 'body')
		.map((segment) => segment.text)
		.join('\n');
}

const LINE_LONGEST = 180;

function firstLine(body: string): string {
	const paragraph = openText(body)
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line !== '' && !line.startsWith('#') && !line.startsWith('!['));
	if (!paragraph) return '';
	const plain = plainQuote(paragraph);
	if (plain.length <= LINE_LONGEST) return plain;
	return `${plain.slice(0, plain.lastIndexOf(' ', LINE_LONGEST))}…`;
}

export function indexWorld(world: DeskWorld): WorldIndex {
	const ties: WorldIndex['ties'] = new Map();
	const tie = (id: string, other: string, label: string, secret: boolean) => {
		const list = ties.get(id);
		if (list) list.push({ other, label, secret });
		else ties.set(id, [{ other, label, secret }]);
	};
	for (const one of world.ties) {
		tie(one.from, one.to, one.label, one.secret);
		tie(one.to, one.from, one.inverse, one.secret);
	}
	const names = new Map(world.entries.map((entry) => [entry.id, entry.name]));
	const entries = world.entries.map((entry) => {
		const line = firstLine(entry.body);
		const said = (ties.get(entry.id) ?? [])
			.map((one) => `${one.label} ${names.get(one.other) ?? ''}`)
			.join(' ');
		const labels = [entry.name, ...entry.aliases];
		return {
			...entry,
			labels: labels.map(fold),
			labelWords: labels.map(wordsOf),
			line,
			roleWords: wordsOf(`${line} ${said}`),
			textWords: wordsOf(entry.body)
		};
	});
	return {
		world,
		entries,
		byId: new Map(entries.map((entry) => [entry.id, entry])),
		bySlug: new Map(entries.map((entry) => [entry.slug, entry])),
		ties
	};
}

/** The sentences of an entry, outside every fence, that the players do not have. */
export function hiddenSentences(entry: DeskEntry): string[] {
	if (entry.onlyYou || entry.players === 'whole') return [];
	const told = entry.playersText ? wordsOf(plainQuote(entry.playersText)) : '';
	const found: string[] = [];
	for (const paragraph of openText(entry.body).split(/\n+/)) {
		const line = paragraph.trim();
		if (!line || line.startsWith('#') || line.startsWith('![')) continue;
		for (const sentence of splitIntoSentences(line)) {
			const plain = plainQuote(sentence).replace(/^[-*]\s+/, '');
			if (plain && !told.includes(wordsOf(plain).trim())) found.push(plain);
		}
	}
	return found;
}

/** The entries a statement ties to `id`, each once. */
export function neighbours(index: WorldIndex, id: string): IndexedEntry[] {
	const found = new Map<string, IndexedEntry>();
	for (const { other } of index.ties.get(id) ?? []) {
		const entry = index.byId.get(other);
		if (entry && other !== id) found.set(other, entry);
	}
	return [...found.values()];
}

/** Who is in the room when the party arrives at a place: the people a statement ties to it. */
export function peopleAt(index: WorldIndex, placeId: string): string[] {
	return neighbours(index, placeId)
		.filter((entry) => entry.kind === 'character')
		.map((entry) => entry.id);
}
