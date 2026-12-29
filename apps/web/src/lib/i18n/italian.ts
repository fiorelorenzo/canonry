/**
 * A preposition before a name that opens with an article is written with it: "di Il Faro
 * Cieco" reads as "del Faro Cieco". Only a capitalised article is taken for one.
 */
const ARTICLE = /^(Il |Lo |La |I |Gli |Le |L['’])/;

const FUSED = {
	di: ['del', 'dello', 'della', 'dei', 'degli', 'delle', 'dell’'],
	a: ['al', 'allo', 'alla', 'ai', 'agli', 'alle', 'all’'],
	da: ['dal', 'dallo', 'dalla', 'dai', 'dagli', 'dalle', 'dall’'],
	in: ['nel', 'nello', 'nella', 'nei', 'negli', 'nelle', 'nell’'],
	su: ['sul', 'sullo', 'sulla', 'sui', 'sugli', 'sulle', 'sull’']
} as const;

const ARTICLES = ['il', 'lo', 'la', 'i', 'gli', 'le', 'l'];

/** `preposition` and `name` as Italian writes the two together. */
export function withArticle(preposition: keyof typeof FUSED, name: string): string {
	const article = ARTICLE.exec(name)?.[0];
	if (!article) return `${preposition} ${name}`;
	const at = ARTICLES.indexOf(article.replace(/['’ ]/g, '').toLowerCase());
	const fused = FUSED[preposition][at]!;
	return `${fused}${fused.endsWith('’') ? '' : ' '}${name.slice(article.length)}`;
}

/** The same at the head of a line. */
export const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
