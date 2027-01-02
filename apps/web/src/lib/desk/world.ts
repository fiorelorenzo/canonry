/**
 * The local copy of the world the desk runs on (LOR-2283), and its index. The table reads it
 * once, answers every find from it and goes on with it when the network drops.
 */
import {
	plainWords,
	secretSentences,
	splitFences,
	splitIntoSentences,
	withoutSecretLines
} from '@canonry/lang';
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
	/** Read from a sentence, or derived by a rule, and marked so (guardrail 2). */
	mark: 'read' | 'derived' | null;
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

/** A tie as one of its ends reads it. */
export type Link = Pick<DeskTie, 'label' | 'secret' | 'mark'> & { other: string };

export interface WorldIndex {
	world: DeskWorld;
	entries: IndexedEntry[];
	byId: Map<string, IndexedEntry>;
	bySlug: Map<string, IndexedEntry>;
	/** Both ends of every tie. */
	ties: Map<string, Link[]>;
}

/** Folded, with every run of punctuation one space, and a space before the first word. */
export function wordsOf(text: string): string {
	return ` ${fold(text)
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim()}`;
}

const unfenced = (body: string): string =>
	splitFences(body)
		.filter((segment) => segment.kind === 'body')
		.map((segment) => segment.text)
		.join('\n');

/** The text shown unasked: outside every fence and without what is written as a secret. */
export function openText(body: string): string {
	return unfenced(withoutSecretLines(body));
}

const LINE_LONGEST = 180;

function firstLine(body: string): string {
	const paragraph = openText(body)
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line !== '' && !line.startsWith('#') && !line.startsWith('!['));
	if (!paragraph) return '';
	const plain = plainWords(paragraph);
	if (plain.length <= LINE_LONGEST) return plain;
	return `${plain.slice(0, plain.lastIndexOf(' ', LINE_LONGEST))}…`;
}

export function indexWorld(world: DeskWorld): WorldIndex {
	const ties: WorldIndex['ties'] = new Map();
	const tie = (id: string, link: Link) => {
		const list = ties.get(id);
		if (list) list.push(link);
		else ties.set(id, [link]);
	};
	for (const { from, to, label, inverse, secret, mark } of world.ties) {
		tie(from, { other: to, label, secret, mark });
		tie(to, { other: from, label: inverse, secret, mark });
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

/** The sentences of an entry, outside every fence, that the players do not have, and whether
 * each is written as a secret. */
export function hiddenSentences(entry: DeskEntry): { sentence: string; secret: boolean }[] {
	if (entry.onlyYou) return [];
	const found: { sentence: string; secret: boolean }[] = [];
	// Of one players know whole only a secret is still kept from them.
	if (entry.players !== 'whole') {
		const told = entry.playersText ? wordsOf(plainWords(entry.playersText)) : '';
		for (const paragraph of openText(entry.body).split(/\n+/)) {
			const line = paragraph.trim();
			if (!line || line.startsWith('#') || line.startsWith('![')) continue;
			for (const sentence of splitIntoSentences(line)) {
				const plain = plainWords(sentence).replace(/^[-*]\s+/, '');
				if (plain && !told.includes(wordsOf(plain).trim())) {
					found.push({ sentence: plain, secret: false });
				}
			}
		}
	}
	for (const secret of secretSentences(entry.body)) {
		found.push({ sentence: plainWords(secret.text), secret: true });
	}
	return found;
}

/** The entries tied to `id`, each once. A tie read from a secret, or kept by the GM, never
 * brings anybody onto the screen: it is read behind a press, on the entry. */
export function neighbours(
	index: WorldIndex,
	id: string,
	keep: (link: Link) => boolean = () => true
): IndexedEntry[] {
	const found = new Map<string, IndexedEntry>();
	for (const link of index.ties.get(id) ?? []) {
		const entry = index.byId.get(link.other);
		if (entry && link.other !== id && !link.secret && keep(link)) found.set(link.other, entry);
	}
	return [...found.values()];
}

/** Who is in the room when the party arrives at a place: the people a statement of the GM's, or
 * of the text, ties to it. What a rule derived puts nobody in a room. */
export function peopleAt(index: WorldIndex, placeId: string): string[] {
	return neighbours(index, placeId, (link) => link.mark !== 'derived')
		.filter((entry) => entry.kind === 'character')
		.map((entry) => entry.id);
}
