/**
 * LOR-2283: never an empty page. The server draws the place, the people and the time of a running
 * evening at once; the whole world is read behind it.
 */
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/state', () => ({
	page: {
		data: { universeName: 'Valdoria', streamHead: 0 },
		url: new URL('http://localhost/w/v/table'),
		route: { id: '/w/[universe]/table' },
		params: { universe: 'v' }
	}
}));

const { default: Desk } = await import('./Desk.svelte');

const entry = (id: string, name: string, kind: string) => ({
	id,
	slug: id,
	name,
	aliases: [],
	kind,
	type: kind,
	onlyYou: false,
	body: `${name} is here.`,
	coverId: null,
	players: 'none' as const,
	playersName: null,
	playersText: null,
	ordinal: null
});

describe('the first draw of the desk', () => {
	it('has the place, the people and the session without the local copy', () => {
		const { body } = render(Desk, {
			props: {
				data: {
					locale: 'en',
					universeSlug: 'v',
					userId: 'gm',
					tableTheme: 'dark',
					context: { id: 'e', sessionEntityId: 's', startedAt: '2027-01-01T20:00:00.000Z' },
					aiEnabled: false,
					localSound: false,
					recording: false,
					npcPrice: 0,
					soundPrice: 0,
					covered: false,
					sessions: [{ id: 's', name: 'Session 3', ordinal: 3 }],
					prepare: null,
					first: {
						entries: [entry('rat', 'Gilded Rat', 'place'), entry('al', 'Aldric Vane', 'character')],
						ties: [],
						rules: [],
						sounds: []
					},
					evening: {
						actions: [
							{
								id: 'a',
								evening: 'e',
								at: '2027-01-01T20:00:00.000Z',
								kind: 'start',
								sessionId: 's',
								placeId: 'rat',
								present: ['al']
							}
						],
						drafts: [],
						scene: null,
						preparedCharacterId: null,
						last: null
					}
				}
			}
		});
		expect(body).toContain('Gilded Rat');
		expect(body).toContain('Aldric Vane');
		expect(body).toContain('Session 3');
	});
});
