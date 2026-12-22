/**
 * LOR-1598: a world's name read from what the GM already gave, to fill the name field with.
 * No model: it only suggests, and the GM's own typing always wins.
 */

/** Words that open a sentence with a capital and name nothing. */
const NOT_A_NAME = new Set(
	'i it its this that these those there here he she they we you one everyone nobody questo questa quello quella qui lui lei loro'.split(
		' '
	)
);
const ARTICLES = new Set(['the', 'a', 'an', 'il', 'lo', 'la', 'l', 'un', 'una', 'uno']);

/** "Valdoria is a free port" names Valdoria: up to four capitalised words before "is". */
export function nameFromSentence(sentence: string): string | null {
	const match =
		/^\s*["“«]?(\p{Lu}[\p{L}\p{M}'’-]*(?:\s+\p{Lu}[\p{L}\p{M}'’-]*){0,3})\s+(?:is|was|è|era)(?!\p{L})/u.exec(
			sentence
		);
	if (!match) return null;
	const words = match[1]!.split(/\s+/);
	const first = words[0]!.toLowerCase();
	if (NOT_A_NAME.has(first) || (words.length === 1 && ARTICLES.has(first))) return null;
	return match[1]!;
}

/** "valdoria-reach.zip" is Valdoria Reach. */
export function nameFromFile(fileName: string): string {
	return fileName
		.replace(/\.[a-z0-9]+$/i, '')
		.split(/[-_\s]+/)
		.filter(Boolean)
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(' ');
}
