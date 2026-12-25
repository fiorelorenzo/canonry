/** Every suite there is, in the order a run takes them. */
import type { Suite } from '../suite.js';
import { askSuite } from './ask.js';
import { createSuite } from './create.js';
import { editSuite } from './edit.js';
import { importSuite } from './import.js';
import { readingSuite } from './reading.js';
import { searchSuite } from './search.js';

export const SUITES: readonly Suite[] = [
	readingSuite,
	searchSuite,
	askSuite,
	importSuite,
	editSuite,
	createSuite
];

export function suitesNamed(ids: readonly string[]): Suite[] {
	if (ids.length === 0) return [...SUITES];
	return ids.map((id) => {
		const suite = SUITES.find((s) => s.id === id);
		if (!suite) throw new Error(`no suite ${id}; there are ${SUITES.map((s) => s.id).join(', ')}`);
		return suite;
	});
}
