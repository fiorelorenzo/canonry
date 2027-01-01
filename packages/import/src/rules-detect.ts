/**
 * LOR-2091: whether a page of an upload is rules (a price list, weapon tables, stat blocks) and
 * not world, decided by code from its text, in English and Italian. No model is asked, so it
 * works with generation off and costs nothing. It answers two ways.
 *
 * `sure` is preselected to be kept, so it prefers missing a rules page to taking a lore page for
 * one: a page wrongly taken is kept out of the world until the GM says otherwise. So a sure page
 * has to be mostly lines of mechanics, dense in dice, prices or stat terms, and hold little of what a
 * page that tells something is made of: full sentences, the verbs of somebody or somewhere, a
 * "we". A sentence counts wherever it is, except in a row or a list item that holds a figure of
 * the rules, which describes an item.
 *
 * `maybe` is only listed, preselected to be read as any page is, so a wrong one costs nothing
 * unless the GM keeps it: many figures of the rules and few of the verbs that tell, whatever the
 * prose and however the page is laid out. A catalogue is a maybe too (LOR-2108): a page that is
 * nearly all lines of a name and what the thing is, with or without figures, which read as
 * entries can give a card for every line.
 *
 * A session's log is neither, whatever it counts.
 *
 * It reads whatever is uploaded, in the web process: every pattern here costs one pass.
 */

const DICE = /(?<![\p{L}\p{N}])\d{0,3}d(?:4|6|8|10|12|20|100|%)(?![\p{L}\p{N}])/giu;

const COIN =
	"mo|ma|mr|mp|me|gp|sp|cp|pp|ep|monet[ae](?: d[’'](?:oro|argento)| di rame)?|pezzi d[’'](?:oro|argento)|pezzi di rame|oro|argento|rame|gold|silver|copper|coins?|crediti|credits|€|\\$|£";
const PRICE = new RegExp(
	`(?<![\\p{L}\\p{N}.,])\\d[\\d.,]*\\s?(?:${COIN})(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])[$€£]\\s?\\d[\\d.,]*`,
	'giu'
);

/** Terms that are mechanics wherever they are written. */
const STAT =
	/(?<![\p{L}\p{N}])(?:(?:AC|CA|HP|PF|DC|CD|CR|GS)(?:\s{0,3}[:=])?\s{0,3}[+-]?\d+|(?:STR|DEX|CON|INT|WIS|CHA|FOR|DES|COS|SAG|CAR)(?:\s{0,3}[:=])?\s{0,3}\d+|punt[io] ferita|hit points?|armou?r class|classe armatura|tir[oi] salvezza|saving throws?|tir[oi] per colpire|attack rolls?|azione bonus|bonus action|riposo (?:lungo|breve)|(?:long|short) rest|livello \d+|level \d+|\d+\s?\/\s?(?:giorno|day))(?![\p{L}])|(?<![\p{L}\p{N}])[+-]\d+(?![\p{L}\p{N}])/giu;

/** Words that are mechanics beside a figure and ordinary words without one. */
const WEAK_STAT =
	/(?<![\p{L}])(?:danni|damage|bonus|penalità|penalty|vantaggio|svantaggio|advantage|disadvantage|competenza|proficiency|gittata|range|peso|weight|costo|cost|prezzo|price)(?![\p{L}])/iu;

/** The verbs a page that tells of somebody or somewhere is made of, and the "we" of those who
 * tell what they did. */
const NARRATION =
	/(?<![\p{L}])(?:è|sono|era|erano|ha|hanno|vive|vivono|vuole|vogliono|si trova|is|are|was|were|has|have|had|lives?|wants?|we|our|us|noi|ho|abbiamo|siamo|eravamo|nostr[oaie]|\p{L}{2,}(?:ammo|emmo))(?![\p{L}])/giu;

/** A row or a list item: with a figure of the rules in it, it describes an item and tells nothing. */
const LISTED = /^(?:[|*+-]|\d{1,3}[.)])/;

/** A line that heads the log of a session. */
const SESSION = /^[#>*|\s-]{0,8}(?:session|sessione)\s{0,3}(?:n[.°]\s{0,3}|#)?\d/iu;

/** A full sentence has this many words and ends as one; a line twice as long is prose even
 * without its full stop. */
const SENTENCE_WORDS = 8;
const SENTENCE_END = /[.!?…]["'”’)\]*_]{0,3}$/;
const WORD = /\p{L}{2,}/gu;
/** The most of a page its sentences may hold, and the most characters of them whatever its size:
 * the pages of the world inside a long document are not kept out with its tables. */
const PROSE_SHARE = 0.15;
const PROSE_CHARS = 2_000;

/** A table header that says its figures are prices or damage. */
const FIGURE_COLUMN =
	/(?<![\p{L}])(?:costo|prezzo|valore|danni|danno|peso|gittata|cost|price|value|damage|weight|range)(?![\p{L}])/iu;

/** The most verbs that tell, per hundred words, in a page of rules. */
const TELLING = 1.8;
/** What a page has at least of the figures of the rules to be a maybe: in all, on separate lines
 * and per hundred words. */
const MAYBE_FIGURES = 8;
const MAYBE_LINES = 5;
const MAYBE_DENSITY = 1.8;

/** What a page has at least to be a catalogue: this many things named, on this share of its lines
 * and of its characters. */
const CATALOGUE_ITEMS = 20;
const CATALOGUE_SHARE = 0.75;
/** The most characters of a line that is one item, and words of its name; the least words of
 * what it says of it. */
const ITEM_CHARS = 800;
const ITEM_NAME_WORDS = 8;
/** The most words of a name that only a full stop parts from the rest, as a short sentence does. */
const ITEM_STOP_WORDS = 5;
const ITEM_TEXT_WORDS = 4;
/** What parts a name from what is said of it: a colon or a dash, or else the first full stop. */
const ITEM_BREAK = /:[*_]{0,3}\s|\s[-\u2013]\s|\s?\u2014\s?/;
/** What a list item starts with, the glyphs a PDF or a Word file draws included. */
const ITEM_BULLET = /^(?:[*+\u2022\u25CF\u25AA\u25E6-]|\d{1,3}[.)])\s+/;
const ITEM_STOP = /\.[*_]{0,3}\s/;
/** The verbs a list of people is made of and one of things is not, and how many a hundred words
 * of a catalogue may hold. What a thing is and has is said of it, so those verbs do not count. */
const PEOPLE =
	/(?<![\p{L}])(?:vive|vivono|vuole|vogliono|lives?|wants?|we|our|us|noi|ho|abbiamo|siamo|eravamo|nostr[oaie]|\p{L}{2,}(?:ammo|emmo))(?![\p{L}])/giu;
const PEOPLE_TOLD = 1;
/** A line that goes on with the one before it, as the text of a PDF breaks them. */
const GOES_ON = /^\p{Ll}/u;

/** A table's separator row, given that the line is a row and holds a dash. */
const SEPARATOR_ROW = /^[\s:|-]+$/;

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

interface Line {
	text: string;
	/** Dice and prices. */
	hard: number;
	stat: number;
	mechanic: boolean;
}

/** The lines of `body` that hold text, each with what of the rules it says. The rows of a table
 * whose rows mostly carry figures are all mechanics, whatever a single one says. */
function linesOf(body: string): Line[] {
	const lines: Line[] = [];
	let table: { header: string; rows: Line[] } | null = null;
	const closeTable = (): void => {
		if (!table) return;
		const { header, rows } = table;
		const figures = rows.filter((row) => /\d/.test(row.text));
		const priced = FIGURE_COLUMN.test(header) || rows.some((row) => row.hard > 0 || row.stat > 0);
		if (rows.length > 0 && figures.length * 2 >= rows.length && priced) {
			for (const row of rows) row.mechanic = true;
			// A column named for a price or damage says what its bare figures are.
			if (FIGURE_COLUMN.test(header)) {
				for (const row of figures) row.hard = Math.max(row.hard, 1);
			}
		}
		table = null;
	};
	for (const raw of body.split('\n')) {
		const text = raw.trim();
		if (!text) {
			closeTable();
			continue;
		}
		const row = text.startsWith('|');
		if (row && text.includes('-') && SEPARATOR_ROW.test(text)) continue;
		if (!row) closeTable();
		const hard = count(text, DICE) + count(text, PRICE);
		const stat = count(text, STAT) + (/\d/.test(text) && WEAK_STAT.test(text) ? 1 : 0);
		const line = { text, hard, stat, mechanic: hard + stat > 0 };
		lines.push(line);
		if (!row) continue;
		if (table) table.rows.push(line);
		else table = { header: text, rows: [] };
	}
	closeTable();
	return lines;
}

/** The characters of a line that are written as sentences, a row's cell by cell. */
function proseChars(line: string): number {
	let chars = 0;
	for (const cell of line.startsWith('|') ? line.split('|') : [line]) {
		for (const part of cell.split(/(?<=[.!?…])\s+/)) {
			const words = count(part, WORD);
			if (
				words >= 2 * SENTENCE_WORDS ||
				(words >= SENTENCE_WORDS && SENTENCE_END.test(part.trimEnd()))
			) {
				chars += part.length;
			}
		}
	}
	return chars;
}

/** The name a line gives when it is an item of a catalogue (`Name (code): what it is`, or a row
 * that starts with one), or null. */
function itemName(line: string): string | null {
	if (line.length > ITEM_CHARS || line.startsWith('#')) return null;
	let name: string;
	let said: string;
	let most = ITEM_NAME_WORDS;
	if (line.startsWith('|')) {
		const cells = line.split('|');
		name = cells[1] ?? '';
		said = cells.slice(2).join(' ');
	} else {
		const text = line.replace(ITEM_BULLET, '');
		let found = ITEM_BREAK.exec(text);
		if (!found) {
			found = ITEM_STOP.exec(text);
			most = ITEM_STOP_WORDS;
		}
		if (!found) return null;
		name = text.slice(0, found.index);
		said = text.slice(found.index + found[0].length);
	}
	name = name.replace(/[*_`[\]]/g, '').trim();
	// What is in brackets tells two things of one name apart, and is no part of its length.
	const bare = name.replace(/\([^()]*\)?/g, ' ').trim();
	// A line of running text that a PDF broke starts in lower case, and names nothing.
	const starts = line.startsWith('|') || ITEM_BULLET.test(line) ? /^\p{L}/u : /^[\p{Lu}\p{Lo}]/u;
	if (!starts.test(bare) || bare.split(/\s+/).length > most) return null;
	return count(said, WORD) >= ITEM_TEXT_WORDS ? name.toLowerCase() : null;
}

/** Whether a page is nearly all things named one by one, each with what it is. Names are counted
 * once, so what two people say to each other is not one. */
function isCatalogue(lines: readonly Line[]): boolean {
	const names = new Set<string>();
	let itemChars = 0;
	let chars = 0;
	let entries = 0;
	let words = 0;
	let people = 0;
	let inItem = false;
	for (const { text } of lines) {
		chars += text.length;
		words += count(text, WORD);
		people += count(text, PEOPLE);
		const name = itemName(text);
		if (name === null && inItem && GOES_ON.test(text)) {
			itemChars += text.length;
			continue;
		}
		entries += 1;
		inItem = name !== null;
		if (name === null) continue;
		names.add(name);
		itemChars += text.length;
	}
	return (
		names.size >= CATALOGUE_ITEMS &&
		names.size >= CATALOGUE_SHARE * entries &&
		itemChars >= CATALOGUE_SHARE * chars &&
		100 * people <= PEOPLE_TOLD * words
	);
}

/** A page that says in its title that it is rules: asked about whatever its text holds, since a
 * page of rules in prose has few figures. */
const RULES_TITLE =
	/^(?:(?:the|le|la|i|gli|my|le mie|i miei)\s+)?(?:rules|regole|regolamento|rulebook|house ?rules|homebrew rules)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:rules|rulebook|house ?rules|regolamento)\s*$/iu;

/** A word of a game's rules: a title alone could head the rules of a guild. */
const GAME =
	/(?<![\p{L}])(?:tir[oi]|dad[oi]|difficoltà|vantaggio|svantaggio|turn[oi]|round|prov[ae]|azion[ei]|check|rolls?|dice|die|advantage|disadvantage|difficulty|turns?|actions?)(?![\p{L}])/iu;

export type RulesTier = 'sure' | 'maybe';

/** How surely a page's text is rules, or null when it is not. */
export function rulesTier(body: string, title = ''): RulesTier | null {
	const lines = linesOf(body);
	let chars = 0;
	let mechanicChars = 0;
	let mechanicLines = 0;
	let hard = 0;
	let stat = 0;
	let words = 0;
	let told = 0;
	let prose = 0;
	for (const line of lines) {
		if (SESSION.test(line.text)) return null;
		if (!line.mechanic || !LISTED.test(line.text)) prose += proseChars(line.text);
		chars += line.text.length;
		words += count(line.text, /[\p{L}\p{N}]+/gu);
		told += count(line.text, NARRATION);
		hard += line.hard;
		stat += line.stat;
		if (line.mechanic) {
			mechanicChars += line.text.length;
			mechanicLines += 1;
		}
	}
	if (words === 0) return null;
	const share = mechanicChars / chars;
	const per100 = (n: number) => (100 * n) / words;
	const tells = per100(told) > TELLING;
	if (!tells && prose <= Math.min(PROSE_CHARS, PROSE_SHARE * chars)) {
		// Lists and tables of prices or dice.
		if (share >= 0.55 && mechanicLines >= 5 && per100(hard) >= 2.5) return 'sure';
		// Longer pages of stat terms, which have to hold even less telling.
		if (share >= 0.5 && mechanicLines >= 15 && per100(hard + stat) >= 3 && per100(told) <= 1.4) {
			return 'sure';
		}
	}
	const many =
		!tells &&
		hard + stat >= MAYBE_FIGURES &&
		mechanicLines >= MAYBE_LINES &&
		per100(hard + stat) >= MAYBE_DENSITY;
	const titled = RULES_TITLE.test(title.trim()) && (mechanicLines > 0 || GAME.test(body));
	return many || isCatalogue(lines) || titled ? 'maybe' : null;
}
