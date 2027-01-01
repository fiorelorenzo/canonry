/** LV6: what the card on top of the queue draws while it waits and once it is decided. */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { messages } from '#lib/i18n/index.ts';
import DecisionCard from './DecisionCard.svelte';
import { Decisions, type DecisionRow } from './decisions.svelte.ts';
import ProposalDiffCard from './ProposalDiffCard.svelte';
import { sameLink } from './queue.js';
import { proseDiff } from './proseDiff.ts';

const candidate = (outcome: string) => ({
	id: 'a',
	kind: 'update',
	outcome,
	rationale: 'The inn is old.',
	rejectReason: null,
	targetName: 'Mira',
	targetType: null,
	gmOnly: false,
	targetSlug: null,
	relatedName: null,
	waitingOnEntries: [],
	relationLabel: null,
	relationKey: null,
	diff: proseDiff('Mira keeps the inn.', 'Mira keeps the old inn.'),
	evidenceViews: [],
	evidenceCaveat: null,
	relationVocab: null,
	origin: 'loremaster',
	currentText: null,
	valueClaim: null,
	timing: null
});

// The cost reads the page's language and balance.
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), route: { id: null }, data: { locale: 'it' } }
}));

describe('the card on top of the queue', () => {
	const drawn = (busy: boolean) => {
		const decisions = new Decisions<DecisionRow>(
			[{ id: 'a', title: 'Mira', outcome: 'pending', card: 'undrafted' }],
			{ universeSlug: () => 'world', locale: () => 'en' }
		);
		decisions.busy = busy;
		return render(DecisionCard, {
			props: {
				decisions,
				card: { type: 'change', candidate: candidate('pending'), sentence: null },
				universeSlug: 'world',
				locale: 'en',
				headingLevel: 2,
				stack: true
			} as never
		}).body;
	};

	it('cannot be pressed while the last decision is being written, and says so', () => {
		expect(drawn(true)).toMatch(/<fieldset[^>]*\sdisabled/);
		expect(drawn(true)).toContain('Saving your decision');
		expect(drawn(false)).not.toMatch(/<fieldset[^>]*\sdisabled/);
		expect(drawn(false)).not.toContain('Saving your decision');
	});

	it('sets the old sentence over the new one only while the change is still proposed', () => {
		const body = (outcome: string) =>
			render(ProposalDiffCard, {
				props: {
					candidate: candidate(outcome),
					universeSlug: 'world',
					locale: 'en',
					headingLevel: 2,
					why: { sources: {} }
				} as never
			}).body;
		expect(body('pending')).toContain('data-short-change');
		expect(body('accepted')).not.toContain('data-short-change');
	});
});

/** LOR-2258: the card that fills the desk. */
describe('the card of a new entry on the queue', () => {
	const link = {
		key: 'l',
		id: 'l',
		type: 'new',
		from: 'Mira',
		label: 'guards',
		to: 'The Rat',
		fromEnd: 'a',
		toEnd: 'r',
		waitingFor: null,
		version: 0,
		inverse: null,
		kinds: null,
		traits: [],
		rationale: '',
		isFrom: true,
		otherKind: null,
		evidence: [],
		caveat: null
	};
	const drawn = () => {
		const decisions = new Decisions<DecisionRow>(
			[{ id: 'a', title: 'Mira', outcome: 'pending', card: 'change' }],
			{ universeSlug: () => 'world', locale: () => 'en' }
		);
		return render(DecisionCard, {
			props: {
				decisions,
				card: {
					type: 'change',
					candidate: { ...candidate('pending'), kind: 'create' },
					sentence: null,
					links: [link],
					editable: { name: 'Mira', type: 'character', body: 'Mira keeps the inn.' }
				},
				universeSlug: 'world',
				locale: 'en',
				headingLevel: 2,
				stack: true
			} as never
		}).body;
	};

	it('keeps its buttons under the scroll, and offers no accept before it is read', () => {
		const body = drawn();
		const [scrolled, foot] = body.split('data-card-foot');
		expect(scrolled).not.toMatch(/<button[^>]*>[^<]*(<!--[^>]*-->)*\s*(Accept|Reject|Edit)\b/);
		for (const word of ['Reject', 'Edit', 'See the rest']) expect(foot).toContain(word);
		expect(foot).not.toContain('Accept');
	});

	it('draws its link as a row that is off until the GM turns it on', () => {
		const row = /<li[^>]*data-link="l"[\s\S]*?<\/li>/.exec(drawn())![0];
		expect(row).toContain('type="checkbox"');
		expect(row).not.toContain('checked');
		expect(row).toContain('New link type');
	});
});

describe('what a change to an entry shows (LOR-2258)', () => {
	it('shows what the entry says now above what is added at its end', () => {
		const body = render(ProposalDiffCard, {
			props: {
				candidate: {
					...candidate('pending'),
					diff: proseDiff('Mira keeps the inn.', 'Mira keeps the inn. She owes money.')
				},
				universeSlug: 'world',
				locale: 'en',
				headingLevel: 2,
				why: { sources: {} },
				entryText: 'Mira keeps the inn.'
			} as never
		}).body;
		expect(body).toContain('data-appended');
		expect(body.indexOf('Mira keeps the inn.')).toBeLessThan(body.indexOf('She owes money.'));
		expect(body).toContain('Added at the end');
	});

	it('says nothing of traits a new link type does not have', () => {
		const body = render(ProposalDiffCard, {
			props: {
				candidate: {
					...candidate('pending'),
					kind: 'relation_type_new',
					diff: proseDiff('', ''),
					relationVocab: {
						kind: 'relation_type_new',
						key: null,
						label: 'guards',
						inverseLabel: 'guarded by',
						cardinality: 'many_to_many',
						allowedFrom: ['character'],
						allowedTo: ['place'],
						characteristics: {
							objectKind: 'entity',
							valueType: null,
							symmetric: false,
							transitive: false,
							functional: false,
							temporal: false,
							inverse: null,
							origin: 'import'
						},
						proposedLabel: null,
						addFrom: null,
						addTo: null,
						relations: []
					}
				},
				universeSlug: 'world',
				locale: 'it',
				headingLevel: 2
			} as never
		}).body;
		expect(body).toContain('Vale per');
		expect(body).not.toContain('molti a molti');
		expect(body).not.toContain(messages('it').universe.relations.predicate.noTraits);
	});
});

describe('what drafting costs on the queue', () => {
	it('is a mark and a number on the button, in words only for hover, focus and readers', () => {
		const decisions = new Decisions<DecisionRow>(
			[{ id: 'a', title: 'Mira', outcome: 'pending', card: 'undrafted' }],
			{ universeSlug: () => 'world', locale: () => 'it' }
		);
		const body = render(DecisionCard, {
			props: {
				decisions,
				card: { type: 'change', candidate: candidate('pending'), sentence: null },
				universeSlug: 'world',
				locale: 'it',
				headingLevel: 2,
				stack: true,
				draftPrice: 2,
				onDraft: () => {}
			} as never
		}).body;
		const cost = /<span[^>]*data-cost[\s\S]*?<\/button>/.exec(body)![0];
		expect(cost).toContain('<svg');
		expect(cost).toContain('>2</span>');
		expect(cost).toMatch(/sr-only">\s*2 crediti/);
		expect(body).not.toContain('Prepara la modifica ·');
	});
});

describe('what the queue says and withholds (LOR-2258)', () => {
	const bare = {
		key: 'l',
		id: 'l',
		type: 'new',
		from: 'Mira',
		label: 'guards',
		to: 'The Rat',
		fromEnd: 'a',
		toEnd: 'r',
		waitingFor: null,
		version: 0,
		inverse: 'guarded by',
		kinds: null,
		traits: [],
		rationale: '',
		isFrom: true,
		otherKind: null,
		evidence: [],
		caveat: null
	};
	const drawn = (failure: string | null = null) => {
		const decisions = new Decisions<DecisionRow>(
			[{ id: 'a', title: 'Mira', outcome: 'pending', card: 'change' }],
			{ universeSlug: () => 'world', locale: () => 'en' }
		);
		decisions.failure = failure;
		return render(DecisionCard, {
			props: {
				decisions,
				card: {
					type: 'change',
					candidate: { ...candidate('pending'), kind: 'create' },
					sentence: null,
					links: [bare]
				},
				universeSlug: 'world',
				locale: 'en',
				headingLevel: 2,
				stack: true
			} as never
		}).body;
	};

	it('cannot tick a link with no source, and says why', () => {
		const row = /<li[^>]*data-link="l"[\s\S]*?<\/li>/.exec(drawn())![0];
		expect(row).toMatch(/<input[^>]*type="checkbox"[^>]*disabled/);
		expect(row).toContain('No source');
	});

	it('keeps what a new type brings one press away on its row', () => {
		expect(drawn()).toMatch(
			/<details[^>]*data-link-brings="new"[\s\S]*?<summary[\s\S]*?New link type[\s\S]*?guarded by[\s\S]*?<\/details>/
		);
	});

	it('announces a failure at once and what was decided politely', () => {
		const body = drawn('Nope');
		expect(body).toMatch(/role="alert"[\s\S]*?Nope/);
		expect(body).toMatch(
			/<div[^>]*data-done-line[^>]*role="status"|role="status"[^>]*data-done-line/
		);
	});
});

describe('which rows are one link (LOR-2258)', () => {
	const link = {
		from: 'Mira',
		label: 'guards',
		to: 'The Rat',
		fromEnd: 'a',
		toEnd: 'r',
		type: null
	};

	it('is decided by both ends, the words and the type, never by names alone', () => {
		expect(sameLink(link)).toBe(sameLink({ ...link }));
		expect(sameLink({ ...link, toEnd: 'another' })).not.toBe(sameLink(link));
		expect(sameLink({ ...link, type: 'new' as const })).not.toBe(sameLink(link));
	});
});
