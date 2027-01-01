/**
 * Whether the words typed are said or asked rather than being the name of something, in Italian
 * and English, decided by how they are written and never by a model.
 */

const words = (list: string) => new Set(list.split(' '));

const INTERROGATIVES = words(
	'chi che cosa cos come com dove dov quando perché perche quale quali qual quanto quanta quanti quante quant ' +
		'who whom whose what why how where when which whos whats wheres hows'
);
/** An Italian question may open with one of these before its interrogative: "a chi", "in che". */
const PREPOSITIONS = words('a di da in con su per tra fra');
/** Asking him to do something. */
const REQUESTS = words(
	'dimmi dicci parlami parlaci raccontami raccontaci descrivi descrivimi riassumi riassumimi elenca elencami ' +
		'inventa inventami scrivi scrivimi proponi proponimi suggerisci dammi fammi mostrami trova trovami spiega spiegami crea genera aggiungi ' +
		'tell describe summarize summarise list invent write suggest give make show find explain create generate add ' +
		'aiutami aiutaci aiuto help recap riassunto summary idee idea ideas brainstorm consigliami vorrei voglio puoi potresti serve servono need'
);
/** What a question or a remark following an answer opens with. */
const FOLLOWING = words('e ed ma poi allora anche and but then also');
/** Openers that make an English question of what follows. */
const AUXILIARIES = words('is are was were do does did has have had can could will would should');
/** Common verbs: a sentence with one is said about the world, not the name of something. */
const VERBS = words(
	'è sono era erano sarà ha hanno aveva sa sanno sapeva conosce conoscono deve devono può possono vuole vogliono ' +
		'succede successo accaduto manca beve vive lavora odia ama comanda possiede mente nasconde cerca ' +
		'is are was were has have had does did knows knew owes happens happened lives works drinks hates loves rules owns hides wants can should'
);

/** "I need…", "mi serve…", "ho bisogno…". */
const WANTING = /^(?:i|we) (?:need|want)\b|^(?:mi|ci) serv(?:e|ono)\b|^ho bisogno\b/;
/** The words a title leaves small. */
const SMALL = words(
	'a ad al alla con da de dei del della delle di e ed il in la le lo gli i of the and or on at to von'
);

/** Every word that a title would capitalise is capitalised: "Do Not Enter" is a name. */
export function isTitle(typed: string): boolean {
	const parts = typed.trim().split(/\s+/);
	if (parts.length < 2 || typed.includes('?') || !/^\p{Lu}/u.test(parts[0])) return false;
	return parts.every((part) => /^[\p{Lu}\p{N}]/u.test(part) || SMALL.has(part));
}

/** The longest a name is taken to be. */
const NAME_WORDS = 5;

/** Written as a question, not as something that happened: a mark of it, or an interrogative first. */
export function isQuestion(typed: string): boolean {
	const text = typed.normalize('NFC').toLowerCase();
	if (text.includes('?')) return true;
	const [first = '', second = ''] = text.match(/[\p{L}\p{N}]+/gu) ?? [];
	return INTERROGATIVES.has(first) || (PREPOSITIONS.has(first) && INTERROGATIVES.has(second));
}

/** A sentence about something that happened, as a GM notes it: a few words with a verb, or longer
 * than a name. */
export function saysSomething(typed: string): boolean {
	const parts =
		typed
			.normalize('NFC')
			.toLowerCase()
			.match(/[\p{L}\p{N}]+/gu) ?? [];
	if (isQuestion(typed) || isTitle(typed.trim())) return false;
	return parts.length >= 3 && (parts.length >= 4 || parts.some((part) => VERBS.has(part)));
}

export function asksSomething(typed: string): boolean {
	const text = typed.normalize('NFC').toLowerCase();
	if (text.includes('?')) return true;
	const parts = text.match(/[\p{L}\p{N}]+/gu) ?? [];
	const [first = '', second = ''] = parts;
	if (INTERROGATIVES.has(first)) return true;
	if (parts.length === 1) return false;
	if (WANTING.test(parts.join(' '))) return true;
	if (PREPOSITIONS.has(first) && INTERROGATIVES.has(second)) return true;
	if (REQUESTS.has(first) || FOLLOWING.has(first) || AUXILIARIES.has(first)) return true;
	if (parts.length >= 3 && parts.some((part) => VERBS.has(part))) return true;
	return parts.length > NAME_WORDS;
}
