import { describe, expect, it } from 'vitest';
import { browsed } from './browse.ts';

const entries = [
	{ id: 'old', updatedAt: '2026-01-01T00:00:00Z' },
	{ id: 'newest', updatedAt: '2026-12-30T00:00:00Z' },
	{ id: 'secret', updatedAt: '2026-12-31T00:00:00Z' },
	{ id: 'older', updatedAt: '2025-01-01T00:00:00Z' }
];
const commands = [
	{ id: 'new-entry', browse: true },
	{ id: 'nav-map', browse: true },
	{ id: 'settings-keys' }
];

describe('what is offered with nothing typed', () => {
	it('is the three entries changed last and the commands marked for it', () => {
		expect(browsed({ entries, commands, onTable: false })).toEqual({
			entries: ['secret', 'newest', 'old'],
			commands: ['new-entry', 'nav-map']
		});
	});

	it('names no entry at the table, where players read the screen', () => {
		expect(browsed({ entries, commands, onTable: true })).toEqual({
			entries: [],
			commands: ['new-entry', 'nav-map']
		});
	});
});
