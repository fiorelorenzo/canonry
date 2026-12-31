/**
 * The small world beside the account forms: a corner of the sample world. Drawn, never read
 * from anybody's own. The names are canon proper nouns and stay as they are in every language.
 */
import type { EngineLink, EngineNode } from '@canonry/map';

export const DOOR_ENTRIES: Pick<EngineNode, 'id' | 'name' | 'kind'>[] = [
	{ id: 'aldric', name: 'Aldric Vane', kind: 'character' },
	{ id: 'iselde', name: 'Iselde Wrenn', kind: 'character' },
	{ id: 'sennah', name: 'Mother Sennah', kind: 'character' },
	{ id: 'corvin', name: 'Corvin Ashe', kind: 'character' },
	{ id: 'rat', name: 'The Gilded Rat', kind: 'place' },
	{ id: 'cairn', name: 'Cairnmouth', kind: 'place' },
	{ id: 'watch', name: 'The Valdoria Watch', kind: 'faction' },
	{ id: 'ledger', name: 'The Ashen Ledger', kind: 'faction' },
	{ id: 'winter', name: 'Sable Winter', kind: 'event' },
	{ id: 'debts', name: 'Ledger of debts', kind: 'item' }
];

const PAIRS: [string, string][] = [
	['aldric', 'watch'],
	['aldric', 'iselde'],
	['aldric', 'sennah'],
	['aldric', 'rat'],
	['aldric', 'ledger'],
	['iselde', 'watch'],
	['sennah', 'rat'],
	['corvin', 'ledger'],
	['corvin', 'debts'],
	['debts', 'rat'],
	['winter', 'cairn'],
	['winter', 'watch']
];

const at = (id: string) => DOOR_ENTRIES.findIndex((entry) => entry.id === id);

export const DOOR_LINKS: EngineLink[] = PAIRS.map(([from, to]) => ({
	a: at(from),
	b: at(to),
	style: 'written',
	byModel: false,
	read: false,
	words: ''
}));
