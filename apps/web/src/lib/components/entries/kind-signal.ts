/**
 * LOR-1597: what kind a new entry says it is, read from the GM's own words with no model and no
 * credit. The signal is a kind's name (its English or Italian word, or a GM's own kind under
 * any of its labels) written in the entry's name or in one of its first sentences, which is
 * where a thing is said to be what it is. It only proposes: the GM confirms.
 *
 * A `[[mention]]` is left out of the matching, since it names another entry, not this one.
 */
import type { EntityKindKey } from '@canonry/db/schema';
import { splitIntoSentences, plainWords } from '@canonry/lang';
import type { KindCatalogue } from '#lib/kinds.ts';

const SENTENCES_READ = 3;

/** The shipped kinds' names in English and Italian. Written here because a browser is sent one
 * catalogue, and the GM may write in either language. */
export const SHIPPED_KIND_WORDS = {
	character: ['Character', 'Personaggio'],
	place: ['Place', 'Luogo'],
	faction: ['Faction', 'Fazione'],
	event: ['Event', 'Evento'],
	item: ['Item', 'Oggetto'],
	session: ['Session', 'Sessione']
} as const;

export interface KindSignal {
	kind: EntityKindKey;
	/** The name or the sentence the kind's word is written in. */
	quote: string;
	from: 'name' | 'text';
}

interface KindWord {
	kind: EntityKindKey;
	own: boolean;
	pattern: RegExp;
}

function kindWords(kinds: KindCatalogue): KindWord[] {
	return kinds.browsable().flatMap((view) => {
		const words = view.shipped
			? SHIPPED_KIND_WORDS[view.key as keyof typeof SHIPPED_KIND_WORDS]
			: [view.label, ...Object.values(view.labels ?? {})];
		return [...new Set(words.map((word) => word.trim()).filter(Boolean))].map((word) => ({
			kind: view.key,
			own: !view.shipped,
			pattern: new RegExp(
				`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
				'iu'
			)
		}));
	});
}

/** The kind the words say, or null when no kind's word is in them. In one sentence a GM's own
 * kind beats a shipped one (it says more), then the earlier word wins. */
export function kindFromWriting(
	name: string,
	body: string,
	kinds: KindCatalogue
): KindSignal | null {
	const words = kindWords(kinds);
	const units = [
		{ text: name, from: 'name' as const },
		...splitIntoSentences(body)
			.filter((sentence) => !sentence.startsWith('#') && !sentence.startsWith(':::'))
			.slice(0, SENTENCES_READ)
			.map((text) => ({ text, from: 'text' as const }))
	];
	for (const unit of units) {
		const readable = unit.text.replace(/\[\[[^\]\n]*\]\]/g, ' ');
		const found = words
			.flatMap((word) => {
				const at = readable.search(word.pattern);
				return at === -1 ? [] : [{ ...word, at }];
			})
			.sort((a, b) => Number(b.own) - Number(a.own) || a.at - b.at)[0];
		if (found) {
			return { kind: found.kind, quote: plainWords(unit.text), from: unit.from };
		}
	}
	return null;
}
