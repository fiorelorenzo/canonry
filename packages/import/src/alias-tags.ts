/**
 * LOR-1232 (B53): a Canonry export writes each entry's aliases as the plain `aliases` list every
 * Obsidian-style reader understands, and the language of each tagged one beside it as
 * `alias_languages`, a JSON object from the alias text to its language
 * (`alias_languages: {"Il Ratto Dorato":"it"}`, which is also a valid YAML flow mapping).
 *
 * Reading that back is not a model's job, and does not go through one: the model proposes which
 * names an entry has, from the prose of the file, and the file's own frontmatter says which of
 * those names are in which language. So the tags come out of the source text here, by exact text,
 * and a name the file does not tag stays untagged. A source that is not a Canonry export has no
 * such line and gets none.
 */
import {
	aliasKey,
	aliasLanguageOf,
	functionWords,
	LOCALES,
	sentenceSpans,
	type EntityAlias
} from '@canonry/lang';

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** The tags a source document's frontmatter gives, keyed by `aliasKey` of the alias text. Empty
 * when the document has no frontmatter, no such line, or a line that is not a JSON object. */
export function aliasLanguagesFromFrontmatter(source: string | undefined): Map<string, string> {
	const tags = new Map<string, string>();
	const block = source === undefined ? null : FRONTMATTER.exec(source)?.[1];
	if (!block) return tags;
	for (const line of block.split(/\r?\n/)) {
		if (!line.startsWith('alias_languages:')) continue;
		let parsed: unknown;
		try {
			parsed = JSON.parse(line.slice('alias_languages:'.length));
		} catch {
			return tags;
		}
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return tags;
		for (const [text, language] of Object.entries(parsed)) {
			const tag = aliasLanguageOf(language);
			if (tag !== null) tags.set(aliasKey(text), tag);
		}
		return tags;
	}
	return tags;
}

/**
 * The alias texts as a patch writes them: a plain string for one the source does not tag, so a
 * patch with no tags in it is byte-for-byte what it was before aliases had languages, and a
 * `{ text, language }` for one it does.
 */
export function tagAliasesFromSource(
	texts: readonly string[],
	tags: ReadonlyMap<string, string>
): Array<string | EntityAlias> {
	return texts.map((text) => {
		const language = tags.get(aliasKey(text));
		return language === undefined ? text : { text, language };
	});
}

/** The words a sentence about a page's filing is made of, beside the tags it names. */
const FILING_VERB =
	/^(?:tag|tags|tagged|filed|categori[sz]ed|etichett\p{L}*|taggat\p{L}*|categorizzat\p{L}*)$/u;
const FILING_NOUNS = new Set(['entry', 'note', 'page', 'voce', 'nota', 'pagina']);
const SPOKEN = new Set(LOCALES.flatMap(functionWords));

const words = (text: string) => text.toLowerCase().match(/\p{L}+/gu) ?? [];

/**
 * LOR-2259: a summary without the sentences that only say how its page is tagged ("Tagged as a
 * watch haunt."): the frontmatter is the owner's filing, not something the page says. A sentence
 * goes only when it uses a word for filing and every other word of it is one of the page's tags
 * or a function word.
 */
export function withoutFiling(text: string, source: string | undefined): string {
	const block = source === undefined ? null : FRONTMATTER.exec(source)?.[1];
	const tags = /^tags:[ \t]*(.*(?:\r?\n[ \t]+-.*)*)/m.exec(block ?? '')?.[1];
	if (!tags) return text;
	const filed = new Set(words(`${tags} ${/^type:[ \t]*(.*)$/m.exec(block!)?.[1] ?? ''}`));
	const filing = sentenceSpans(text).filter((span) => {
		const said = words(span.text);
		return (
			said.some((word) => FILING_VERB.test(word)) &&
			said.every(
				(word) =>
					FILING_VERB.test(word) || FILING_NOUNS.has(word) || SPOKEN.has(word) || filed.has(word)
			)
		);
	});
	if (filing.length === 0) return text;
	return filing
		.reduceRight((kept, span) => kept.slice(0, span.start) + kept.slice(span.end), text)
		.replace(/[ \t]+(?=\n|$)/g, '')
		.trim();
}
