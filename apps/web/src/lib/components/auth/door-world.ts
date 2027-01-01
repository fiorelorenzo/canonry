/**
 * The small world beside the account forms: a corner of the sample world. Drawn, never read
 * from anybody's own.
 */
import type { EngineLink, EngineNode } from '@canonry/map';
import type { Locale } from '#lib/i18n/index.ts';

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

/** The sample's names as an Italian game master would write them; people keep their own. */
const ITALIAN: Record<string, string> = {
	rat: 'Il Ratto Dorato',
	sennah: 'Madre Sennah',
	watch: 'La Guardia di Valdoria',
	ledger: 'Il Registro di Cenere',
	winter: 'Inverno Nero',
	debts: 'Registro dei debiti'
};

export const doorEntries = (locale: Locale): typeof DOOR_ENTRIES =>
	locale === 'it'
		? DOOR_ENTRIES.map((entry) => ({ ...entry, name: ITALIAN[entry.id] ?? entry.name }))
		: DOOR_ENTRIES;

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
