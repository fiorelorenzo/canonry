/**
 * Italian writes a preposition and the article of the name after it as one word: "di Il Faro
 * Cieco" reads as "del Faro Cieco". Only a capitalised article is taken for one.
 */
const FUSED = {
	di: ['del', 'dello', 'della', 'dei', 'degli', 'delle', 'dell’'],
	a: ['al', 'allo', 'alla', 'ai', 'agli', 'alle', 'all’'],
	da: ['dal', 'dallo', 'dalla', 'dai', 'dagli', 'dalle', 'dall’'],
	in: ['nel', 'nello', 'nella', 'nei', 'negli', 'nelle', 'nell’'],
	su: ['sul', 'sullo', 'sulla', 'sui', 'sugli', 'sulle', 'sull’']
} as const;

type Preposition = keyof typeof FUSED;

const ARTICLES = ['il', 'lo', 'la', 'i', 'gli', 'le', 'l'];

const NAME_ARTICLE = /^(Il |Lo |La |I |Gli |Le |L['’])/;

function fuse(preposition: Preposition, article: string): string {
	const fused = FUSED[preposition][ARTICLES.indexOf(article.replace(/['’ ]/g, '').toLowerCase())]!;
	return `${fused}${fused.endsWith('’') ? '' : ' '}`;
}

/** `preposition` and `name` as Italian writes the two together. */
export function withArticle(preposition: Preposition, name: string): string {
	const article = NAME_ARTICLE.exec(name)?.[0];
	return article
		? `${fuse(preposition, article)}${name.slice(article.length)}`
		: `${preposition} ${name}`;
}

/** Each way a preposition may already be written, and which one it is. */
const PREPOSITIONS = new Map<string, Preposition>(
	(Object.keys(FUSED) as Preposition[]).flatMap((base) =>
		[base, ...FUSED[base]].map((form) => [form.replace('’', ''), base] as const)
	)
);

/** Matched with case: only a capitalised article, before a capitalised word, is a name's. */
const BEFORE_ARTICLE = new RegExp(
	String.raw`(?<![\p{L}’'])(${[...PREPOSITIONS.keys()]
		.map((form) => `[${form[0]!.toUpperCase()}${form[0]}]${form.slice(1)}`)
		.join('|')}) (\[\[)?(Il |Lo |La |I |Gli |Le |L['’])(?=\p{Lu})`,
	'gu'
);

/** Italian prose with each preposition written together with the article of the name after it:
 * "del [[Il Faro]]" becomes "del [[Faro]]", which names the same entry. */
export function contractArticles(text: string): string {
	return text.replace(
		BEFORE_ARTICLE,
		(_, preposition: string, open: string | undefined, article: string) => {
			const fused = fuse(PREPOSITIONS.get(preposition.toLowerCase())!, article);
			const cased = /^\p{Lu}/u.test(preposition)
				? fused.charAt(0).toUpperCase() + fused.slice(1)
				: fused;
			return `${cased}${open ?? ''}`;
		}
	);
}
