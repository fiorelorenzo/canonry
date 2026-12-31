/** LV6: what the card on top of the queue draws while it waits and once it is decided. */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import DecisionCard from './DecisionCard.svelte';
import { Decisions, type DecisionRow } from './decisions.svelte.ts';
import ProposalDiffCard from './ProposalDiffCard.svelte';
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
