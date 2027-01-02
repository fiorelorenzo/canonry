/**
 * What a conversation is called until the GM names it (LOR-2286): the entries its first
 * question names, out of those the answer drew on, else the question. Made in code, so it is
 * there at once, costs nothing and sends nothing to anyone.
 */
import { fold } from '#lib/command/match.ts';

/** Words that say nothing of which entry is meant, or of what is asked at either end. */
const FILLER = new Set(
	(
		'a ad al alla agli alle con da dagli dal dalla dallo de dei degli del dell della delle dello ' +
		'di e gli i il in l la le lo nel nell nella per su sugli sul sull sulla tra un una uno about ' +
		'an and do does for from of on the to with'
	).split(' ')
);
const MOST = 2;

const wordsOf = (text: string) => fold(text).split(/[^\p{L}\p{N}]+/u);

const unmarked = (question: string) => question.trim().replace(/[\s?!.…]+$/u, '');

/** The cited entries the question names. */
function namedIn(question: string, cited: readonly string[]): string[] {
	const asked = new Set(wordsOf(question));
	return [...new Set(cited)]
		.filter((name) => {
			// Every telling word, so a title holds nothing of a name that was not typed.
			const telling = wordsOf(name).filter((word) => word && !FILLER.has(word));
			return telling.length > 0 && telling.every((word) => asked.has(word));
		})
		.slice(0, MOST);
}

export function conversationTitle(question: string, cited: readonly string[]): string {
	const named = namedIn(question, cited);
	if (named.length > 0) return named.join(', ');
	const said = unmarked(question);
	return said.charAt(0).toLocaleUpperCase() + said.slice(1);
}

const MATTER_WORDS = 4;

/** What the question asks about the entries it names: "cosa manca" of "Cosa manca su Aldric
 * Vane?". Empty when it names none or says nothing else. */
function conversationMatter(question: string, cited: readonly string[]): string {
	const named = namedIn(question, cited);
	if (named.length === 0) return '';
	const taken = new Set(named.flatMap(wordsOf));
	const words = unmarked(question)
		.split(/[\s,;:'’]+/u)
		.filter((word) => word && !wordsOf(word).some((part) => taken.has(part)));
	const trim = () => {
		while (words.length > 0 && FILLER.has(fold(words[0]!))) words.shift();
		while (words.length > 0 && FILLER.has(fold(words.at(-1)!))) words.pop();
	};
	trim();
	words.splice(MATTER_WORDS);
	trim();
	const said = words.join(' ');
	return said.charAt(0).toLocaleLowerCase() + said.slice(1);
}

export interface Nameable {
	conversationId: string;
	startedAt: Date;
	/** The name the GM gave it. */
	title: string | null;
	firstQuestion: string;
	cited: readonly string[];
}

/**
 * What each conversation of a list is called. A name the GM gave stands as it is; of the others,
 * oldest first, one whose name is taken is called name and matter.
 */
export function conversationNames(heads: readonly Nameable[]): Map<string, string> {
	const names = new Map<string, string>();
	const taken = new Set<string>();
	for (const head of heads) {
		if (head.title === null) continue;
		names.set(head.conversationId, head.title);
		taken.add(fold(head.title));
	}
	for (const head of heads.toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
		if (head.title !== null) continue;
		let name = conversationTitle(head.firstQuestion, head.cited);
		if (taken.has(fold(name))) {
			const matter = conversationMatter(head.firstQuestion, head.cited);
			if (matter) name = `${name}, ${matter}`;
		}
		names.set(head.conversationId, name);
		taken.add(fold(name));
	}
	return names;
}
