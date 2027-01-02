import type { World } from './suite.js';

/** The worlds a suite can name. What a `corpora` id is and where it lives is `corpora.json`. */
export const WORLDS: readonly World[] = [
	{ id: 'valdoria', private: false, corpora: [] },
	{ id: 'holdout', private: false, corpora: [] },
	{ id: 'tense', private: false, corpora: [] },
	{ id: 'precision', private: false, corpora: [] },
	{ id: 'valdris', private: false, corpora: ['obsidian-valdris'] },
	{ id: 'atlante', private: false, corpora: ['notes-atlante'] },
	{ id: 'bassa', private: false, corpora: ['pdf-bassa-stagione'] },
	{ id: 'tavern', private: false, corpora: ['pdf-tavern'] },
	{ id: 'kanka', private: true, corpora: ['kanka-italian-campaign'] },
	{ id: 'luca', private: true, corpora: ['onenote-luca'] }
];

export function worldById(id: string): World {
	const world = WORLDS.find((w) => w.id === id);
	if (!world) {
		throw new Error(`no world ${id}; there are ${WORLDS.map((w) => w.id).join(', ')}`);
	}
	return world;
}
