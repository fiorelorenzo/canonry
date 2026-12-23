import { stripMentionSyntax } from './mentions.js';

// LOR-1232, design "Multilingual": an alias is a name an entry goes by, and it carries the
// language that name is in, so "Il Ratto Dorato" and "The Gilded Rat" are two aliases of one inn.
//
// Lives here, with no dependency, for the reason the relation catalogue and the secret-block
// fence do: the mention linker in the browser, `@canonry/db`, the import resolver and the read
// tools all have to agree on what an alias is, and `apps/web` ships this module to the client.

/**
 * One alias of an entry. `language` is a lower-case BCP-47 primary subtag ('en', 'it') or null
 * when nobody has said: the same two-state answer `entity.language` gives, and for the same
 * reason (decision B50). An untagged alias is a real alias: it matches and it links; it just
 * cannot be told apart by language.
 */
export interface EntityAlias {
	text: string;
	language: string | null;
}

/** A BCP-47 primary subtag as the schema stores it: two or three lower-case letters. */
export const ALIAS_LANGUAGE_PATTERN = /^[a-z]{2,3}$/;

/** The primary subtag of a language tag, lower-cased, or null for anything that is not one.
 * Tolerant on purpose (`it-CH`, `IT`, ` it `), because a tag may come from a file or a model;
 * strict in what it returns, because what comes out is what the column accepts. */
export function aliasLanguageOf(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const primary = value.trim().toLowerCase().split(/[-_]/)[0] ?? '';
	return ALIAS_LANGUAGE_PATTERN.test(primary) ? primary : null;
}

/** The alias texts alone, in order: what a search, an embedding or a name list reads. */
export function aliasTexts(aliases: readonly EntityAlias[]): string[] {
	return aliases.map((alias) => alias.text);
}

/** Plain texts as untagged aliases. For a caller that has a name and no language to give. */
export function untaggedAliases(texts: readonly string[]): EntityAlias[] {
	return texts.map((text) => ({ text, language: null }));
}

/** Aliases read from anywhere they may be written down: a plain string (untagged) or a
 * `{ text, language }` object, which is what a proposal's patch, a model's tool call and a
 * stored row can each hold. Anything else is dropped. Not normalised: `normalizeAliases` is. */
export function readAliases(raw: unknown): EntityAlias[] {
	// A raw SQL read hands jsonb back as its text; a typed drizzle read has already parsed it.
	if (typeof raw === 'string') {
		try {
			raw = JSON.parse(raw);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(raw)) return [];
	const read: EntityAlias[] = [];
	for (const item of raw) {
		if (typeof item === 'string') {
			read.push({ text: item, language: null });
		} else if (typeof item === 'object' && item !== null && 'text' in item) {
			const record = item as { text: unknown; language?: unknown };
			if (typeof record.text !== 'string') continue;
			read.push({ text: record.text, language: aliasLanguageOf(record.language) });
		}
	}
	return read;
}

/** The key two aliases are the same alias under: case-folded, with the whitespace collapsed. */
export function aliasKey(text: string): string {
	return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * The aliases an entry may store: trimmed, none empty, none repeated (case-insensitively), none
 * equal to the entry's own name. When two entries are the same text the one with a language wins
 * over one without, and otherwise the first does, so a tag is never lost to a duplicate that
 * says less. Order is kept: it is the order the GM put them in.
 */
export function normalizeAliases(aliases: readonly EntityAlias[], ownName?: string): EntityAlias[] {
	const own = ownName === undefined ? null : aliasKey(ownName);
	const kept = new Map<string, EntityAlias>();
	for (const alias of aliases) {
		const text = alias.text.trim().replace(/\s+/g, ' ');
		const key = aliasKey(text);
		if (key.length === 0 || key === own) continue;
		const language = aliasLanguageOf(alias.language);
		const seen = kept.get(key);
		if (!seen) kept.set(key, { text, language });
		else if (seen.language === null && language !== null) seen.language = language;
	}
	return [...kept.values()];
}

/**
 * The alias list a set of proposed alias *texts* amounts to for an entry that already has
 * `current`: a text the entry already has keeps its language, whatever the proposal said, and
 * a new one is taken as it comes (tagged when the proposal tagged it, untagged otherwise). This
 * is what an accepted proposal writes, because a model's list of names says which names, never
 * which language, and an edit that restates an alias must not erase the tag the GM gave it.
 */
export function mergeAliasTexts(
	current: readonly EntityAlias[],
	proposed: readonly EntityAlias[],
	ownName?: string
): EntityAlias[] {
	const have = new Map(current.map((alias) => [aliasKey(alias.text), alias]));
	return normalizeAliases(
		proposed.map((alias) => {
			const existing = have.get(aliasKey(alias.text));
			return existing ? { text: alias.text, language: existing.language ?? alias.language } : alias;
		}),
		ownName
	);
}

const LEADING_ARTICLE = /^(?:(?:the|a|an|il|lo|la|i|gli|le|un|uno|una) |(?:l|un)['\u2019])/i;

/** The words that stand where a name's own article did: articles, demonstratives and the Italian
 * prepositions that take one in ("dal", "dei"). */
const DETERMINERS: ReadonlySet<string> = new Set(
	(
		'the a an this that these those ' +
		'il lo la i gli le l un uno una ' +
		'del dello della dei degli delle dell al allo alla ai agli alle all ' +
		'dal dallo dalla dai dagli dalle dall nel nello nella nei negli nelle nell ' +
		'sul sullo sulla sui sugli sulle sull col coi questo questa quel quella quei'
	).split(' ')
);

export function isDeterminer(word: string): boolean {
	return DETERMINERS.has(word.toLowerCase());
}

/** Definite and indefinite articles alone: what stands before a noun that says what a thing is. */
const ARTICLES: ReadonlySet<string> = new Set('the a an il lo la i gli le l un uno una'.split(' '));

export function isArticle(word: string): boolean {
	return ARTICLES.has(word.toLowerCase());
}

/** Words that stand for somebody or something named elsewhere. */
const PRONOUNS: ReadonlySet<string> = new Set(
	(
		'i he she it they we you him her them us his hers its their theirs who whom someone ' +
		'somebody nobody anyone everyone ' +
		'io tu lui lei egli ella esso essa essi esse noi voi loro costui costei costoro chi ' +
		'qualcuno nessuno ognuno tutti'
	).split(' ')
);

export function isPronoun(word: string): boolean {
	return PRONOUNS.has(word.toLowerCase());
}

const NEGATIONS: ReadonlySet<string> = new Set('no not never nor neither non né'.split(' '));

/** A word that denies what follows it, "hasn't" and the like included. */
export function isNegation(word: string): boolean {
	const lower = word.toLowerCase().replace(/’/g, "'");
	return NEGATIONS.has(lower) || lower.endsWith("n't");
}

/** `name` without its leading article, spelled as it was: "Il Registro Cenere" is "Registro
 * Cenere". The name itself when it has none. */
export function withoutArticle(name: string): string {
	return name.replace(LEADING_ARTICLE, '');
}

/** `nameKey` without its leading article: what two spellings of one name compare equal on. */
export function bareNameKey(name: string): string {
	return withoutArticle(nameKey(name));
}

/** A name as it is compared when it is found inside prose (LOR-1299): no `[[ ]]`, one kind of
 * apostrophe, case and spacing aside. */
export function nameKey(text: string): string {
	return aliasKey(stripMentionSyntax(text).replace(/\u2019/g, "'"));
}

/** The entries a mention in prose names, by name or alias. An exact match wins; failing one, a
 * leading article on either side is ignored ("Ashen Ledger" is "The Ashen Ledger"). Two or more
 * results mean the mention does not say which. */
export function entriesNamed<T extends { name: string; aliases: readonly EntityAlias[] }>(
	entries: readonly T[],
	mention: string
): T[] {
	const key = nameKey(mention);
	const named = (match: (name: string) => boolean) =>
		entries.filter(
			(entry) => match(entry.name) || entry.aliases.some((alias) => match(alias.text))
		);
	const exact = named((name) => nameKey(name) === key);
	if (exact.length > 0) return exact;
	const bare = withoutArticle(key);
	return named((name) => bareNameKey(name) === bare);
}

/** Whether `query` is one of the aliases' texts (case-insensitive). */
export function hasAlias(aliases: readonly EntityAlias[], query: string): boolean {
	const key = aliasKey(query);
	return aliases.some((alias) => aliasKey(alias.text) === key);
}
