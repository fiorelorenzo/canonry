/** LOR-2284: what the sheet asks before it starts, and where the sign of a recording shows. */
import { describe, expect, it } from 'vitest';
import type { RecordingList, Status } from './api.ts';
import { earlierDrafts, heardNames, signShows } from './start.ts';

const NOW = Date.parse('2027-01-08T21:00:00Z');
const draft = (id: string, hoursAgo: number, sessionEntityId = 's') => ({
	id,
	sessionEntityId,
	source: 'live' as const,
	state: 'awaiting_consent' as const,
	createdAt: new Date(NOW - hoursAgo * 3_600_000).toISOString()
});
const list = (recordings: RecordingList['recordings']) => recordings;

describe('a draft with answers in it', () => {
	it('is offered to the GM only from this evening, and the older ones are let go', () => {
		expect(
			earlierDrafts(list([draft('now', 1), draft('last-week', 168)]), 'live', 's', NOW)
		).toEqual({ tonight: 'now', stale: ['last-week'] });
		expect(earlierDrafts(list([draft('last-week', 168)]), 'live', 's', NOW)).toEqual({
			tonight: null,
			stale: ['last-week']
		});
		expect(earlierDrafts(list([draft('other', 1, 'x')]), 'live', 's', NOW)).toEqual({
			tonight: null,
			stale: []
		});
	});
});

describe('a call', () => {
	it('names everybody who agreed, for the GM to confirm', () => {
		const answer = (name: string, agreed: boolean, withdrawnAt: string | null = null) => ({
			id: name,
			name,
			how: 'own_device' as const,
			agreed,
			answeredAt: '',
			withdrawnAt,
			askAgain: false
		});
		const consent: Status['consent'] = {
			block: null,
			answers: [answer('Ada', true), answer('Bea', true), answer('Cleo', true, 'then')]
		};
		expect(heardNames({ consent })).toBe('Ada, Bea');
	});
});

describe('the sign of a recording', () => {
	it('shows on every page but the desk of its own world', () => {
		expect(signShows('on', 'w', '/w/[universe]/table', 'w')).toBe(false);
		expect(signShows('on', 'w', '/w/[universe]/table', 'other')).toBe(true);
		expect(signShows('paused', 'w', '/w/[universe]/e/[slug]', 'w')).toBe(true);
		expect(signShows('on', 'w', '/settings', undefined)).toBe(true);
		expect(signShows('off', 'w', '/settings', undefined)).toBe(false);
		// Where "Sessioni" already says the recording, on a page of its world.
		expect(signShows('on', 'w', '/w/[universe]/e/[slug]', 'w', true)).toBe(false);
		expect(signShows('on', 'w', '/w/[universe]/e/[slug]', 'other', true)).toBe(true);
	});
});
