/** The letter a world goes by where there is room for one: its name's, past the article. */
const ARTICLE = /^(?:(?:the|a|an|il|lo|la|i|gli|le|un|uno|una) +|(?:l|un)['’])(?=\S)/i;

export function monogram(name: string, locale: string): string {
	return Array.from(name.trim().replace(ARTICLE, ''))[0]?.toLocaleUpperCase(locale) ?? '';
}
