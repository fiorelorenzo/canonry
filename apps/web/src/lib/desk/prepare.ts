/**
 * What the next evening starts from (LOR-2283): where the last one stopped, said in three lines
 * from what is already recorded, and who to bring. No model.
 */
import { plainWords } from '@canonry/lang';
import { reduce, type Action, type Evening } from './evening.ts';
import { openText, wordsOf, type IndexedEntry, type WorldIndex } from './world.ts';

export interface LastEvening {
	sessionId: string | null;
	placeId: string | null;
	actions: Action[];
}

export interface LineWords {
	sentenceOf: (name: string) => string;
	revealed: (names: string) => string;
	note: (text: string) => string;
}

const MOST = 3;

/** The first sentences of a recap or a session entry, outside every secret and note. */
function opening(text: string): string {
	const paragraph = openText(text)
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line && !line.startsWith('#') && !line.startsWith('!['));
	if (!paragraph) return '';
	const plain = plainWords(paragraph);
	return plain.length > 220 ? `${plain.slice(0, plain.lastIndexOf(' ', 220))}…` : plain;
}

export function lastLines(
	index: WorldIndex,
	last: LastEvening | null,
	words: LineWords,
	safe: boolean
): string[] {
	if (!last) return [];
	const evening: Evening = reduce(last.actions);
	const lines: string[] = [];
	const session = last.sessionId ? index.byId.get(last.sessionId) : undefined;
	if (evening.stopped && !safe) lines.push(evening.stopped);
	if (session) {
		const recap = safe ? (session.playersText ?? '') : session.body;
		const first = opening(recap);
		if (first) lines.push(first);
	}
	const revealed = evening.reveals.map((one) =>
		one.sentence ? words.sentenceOf(one.name) : one.name
	);
	if (revealed.length) lines.push(words.revealed([...new Set(revealed)].join(', ')));
	if (!safe) {
		for (const note of evening.notes) {
			if (lines.length >= MOST) break;
			if (note.keep) lines.push(words.note(note.text));
		}
	}
	return lines.slice(0, MOST);
}

/** Who and what to bring: where they stopped, who was with them, and whoever the next session's
 * own text names. */
export function toBring(
	index: WorldIndex,
	last: LastEvening | null,
	lastPlaceId: string | null,
	nextSessionId: string | null
): IndexedEntry[] {
	const ids = new Set<string>();
	const evening = last ? reduce(last.actions) : null;
	const place = evening?.placeId ?? lastPlaceId;
	if (place) ids.add(place);
	for (const id of evening?.present ?? []) ids.add(id);
	const prepared = nextSessionId ? index.byId.get(nextSessionId) : undefined;
	if (prepared?.body) {
		const said = `${wordsOf(prepared.body)} `;
		for (const entry of index.entries) {
			if (entry.kind === 'session') continue;
			if (entry.labelWords.some((label) => label.trim() && said.includes(`${label} `))) {
				ids.add(entry.id);
			}
		}
	}
	return [...ids].flatMap((id) => {
		const entry = index.byId.get(id);
		return entry ? [entry] : [];
	});
}
