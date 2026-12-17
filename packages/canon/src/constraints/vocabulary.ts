import { FLAG_LOCALES, FLAG_STRINGS, type FlagLocale } from './text.js';

// LOR-1306, guardrail 7: "never promise consistency". The product says "here is what does not
// add up"; it never says that a canon is coherent, that a check passed, or that something was
// verified, and the absence of a flag is not such a statement either. This is the vocabulary a
// flag may never use, in each interface language, and the one function that applies it. It is a
// check on the words the product writes (`FLAG_STRINGS`, the interface strings of the flag card,
// what a tool says about flags): a name a GM gave their own entry is theirs and is not scanned.
//
// A word that is never wrong to say (a GM's "coherent order of knights" is a name) is still not
// said by us: the list is of what the product's own sentences must avoid.

const WORD = (alternatives: string): RegExp =>
	new RegExp(`(?<![\\p{L}])(?:${alternatives})(?![\\p{L}])`, 'iu');

export const FORBIDDEN_FLAG_VOCABULARY: Record<
	FlagLocale,
	readonly { name: string; re: RegExp }[]
> = {
	en: [
		{ name: 'consistent', re: WORD('(?:in)?consisten(?:t|cy|cies)') },
		{ name: 'coherent', re: WORD('(?:in)?coheren(?:t|ce|cy)') },
		{ name: 'verified', re: WORD('verif(?:y|ies|ied|ying|ication)') },
		{ name: 'validated', re: WORD('validat(?:e|es|ed|ing|ion)') },
		{ name: 'valid canon', re: WORD('(?:in)?valid\\s+canon|canon\\s+is\\s+(?:in)?valid') },
		{
			name: 'no contradictions',
			re: WORD(
				'(?:no|zero|without|free\\s+of)\\s+(?:contradictions?|conflicts?|errors?|issues?|problems?)'
			)
		},
		{ name: 'contradiction detected', re: WORD('contradiction\\s+detected') },
		{
			name: 'all clear',
			re: WORD('all\\s+clear|all\\s+good|passes|passed|certif\\w*|guarantee\\w*')
		},
		{ name: 'percentage', re: /\d+\s*%/u }
	],
	it: [
		{ name: 'coerente', re: WORD('(?:in)?coeren(?:te|ti|za|ze)') },
		{ name: 'verificato', re: WORD('verific(?:ato|ata|ati|ate|are|a|he|azione|azioni)') },
		{ name: 'validato', re: WORD('valid(?:ato|ata|ati|ate|are|azione)') },
		{
			name: 'canone valido',
			re: WORD('(?:canone|canon)\\s+(?:non\\s+)?valid[oa]|(?:in)?valid[oa]\\s+il\\s+canone')
		},
		{
			name: 'nessuna contraddizione',
			re: WORD(
				'(?:nessun[ao]?|senza|privo\\s+di|priva\\s+di)\\s+(?:contraddizion[ei]|conflitt[oi]|error[ei]|problem[ai])'
			)
		},
		{ name: 'contraddizione rilevata', re: WORD('contraddizione\\s+rilevata') },
		{
			name: 'tutto a posto',
			re: WORD(
				'tutto\\s+a\\s+posto|tutto\\s+ok|superat[oaie]|certificat[oaie]|garantit[oaie]|garanzia'
			)
		},
		{ name: 'percentuale', re: /\d+\s*%/u }
	]
};

/** The forbidden words `text` uses, by name. Both languages' lists are applied whatever language
 * the text is in, because a world is read in a mix of them and an Italian sentence with an English
 * "consistent" in it is the same defect. */
export function forbiddenFlagVocabulary(text: string): string[] {
	const found = new Set<string>();
	for (const locale of FLAG_LOCALES) {
		for (const { name, re } of FORBIDDEN_FLAG_VOCABULARY[locale]) {
			if (re.test(text)) found.add(name);
		}
	}
	return [...found];
}

/** Every string the flag templates contain, with where it is, for the check that scans them. */
export function flagTemplateStrings(): { path: string; text: string }[] {
	const out: { path: string; text: string }[] = [];
	const walk = (path: string, value: unknown): void => {
		if (typeof value === 'string') out.push({ path, text: value });
		else if (Array.isArray(value)) value.forEach((v, i) => walk(`${path}[${i}]`, v));
		else if (typeof value === 'object' && value !== null) {
			for (const [key, v] of Object.entries(value)) walk(`${path}.${key}`, v);
		}
	};
	for (const locale of FLAG_LOCALES) walk(locale, FLAG_STRINGS[locale]);
	return out;
}
