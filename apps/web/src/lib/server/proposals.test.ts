/**
 * `enrichCandidate` is pure, so these need no database: they pin down what the review
 * queue is allowed to show for a proposal that creates an entry.
 *
 * The case that produced this file: an import proposes a new entry as kind `create`, which
 * by construction has no `targetEntityId` yet, so `targetEntity` is null and the card fell
 * back to the generic "New entry" label with an empty diff. A GM was being asked to accept
 * a new entry without ever being shown its name or its prose, which is guardrail 3 read the
 * other way round: if a proposal has to show its evidence, it certainly has to show itself.
 */
import { describe, expect, it } from 'vitest';
import type { ProposalRow } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { enrichCandidate, type ProposalCandidate } from './proposals';

/** Only the columns `enrichCandidate` reads carry meaning here; the rest are filled to
 * satisfy the row type, which is `typeof proposal.$inferSelect`. */
function proposalRow(overrides: Partial<ProposalRow>): ProposalRow {
	return {
		id: '00000000-0000-4000-8000-000000000001',
		universeId: '00000000-0000-4000-8000-0000000000ff',
		planId: null,
		trigger: 'import',
		kind: 'create',
		targetEntityId: null,
		relationTypeId: null,
		relatedEntityId: null,
		patch: {},
		rationale: '',
		locale: null,
		evidence: {},
		rank: 0,
		provider: null,
		modelId: null,
		credits: 0,
		outcome: 'pending',
		rejectReason: null,
		decidedAt: null,
		decidedBy: null,
		appliedRevisionId: null,
		authorKind: 'ai_accepted',
		origin: 'loremaster',
		createdAt: new Date(),
		...overrides
	} as ProposalRow;
}

function candidate(row: ProposalRow): ProposalCandidate {
	return {
		proposal: row,
		targetEntity: null,
		relatedEntity: null,
		targetPendingName: null,
		relatedPendingName: null,
		relationType: null,
		relationVocab: null,
		draftBase: null,
		mention: null,
		filterType: 'place'
	};
}

describe('enrichCandidate, for a proposal that creates an entry', () => {
	it('shows the name and the type the patch declares, since there is no target entity yet', () => {
		const enriched = enrichCandidate(
			candidate(
				proposalRow({
					kind: 'create',
					patch: {
						type: 'place',
						name: 'The Singing Spires of Kelathon',
						slug: 'the-singing-spires-of-kelathon',
						body: 'Seven crystal towers that produce music.'
					}
				})
			)
		);
		expect(enriched.targetName).toBe('The Singing Spires of Kelathon');
		expect(enriched.targetType).toBe('place');
	});

	it("diffs the patch's body, which is the field acceptProposal reads, as all added", () => {
		const enriched = enrichCandidate(
			candidate(
				proposalRow({
					kind: 'create',
					patch: {
						type: 'place',
						name: 'Millbrook',
						slug: 'millbrook',
						body: 'A farming community of twelve hundred souls.'
					}
				})
			)
		);
		expect(enriched.diff.rows.length).toBeGreaterThan(0);
		expect(enriched.diff.rows.every((row) => row.kind === 'added')).toBe(true);
		expect(enriched.diff.rows.map((row) => ('text' in row ? row.text : '')).join(' ')).toContain(
			'A farming community of twelve hundred souls.'
		);
	});

	it('does the same for draft_entity, which shares the create patch shape', () => {
		const enriched = enrichCandidate(
			candidate(
				proposalRow({
					kind: 'draft_entity',
					trigger: 'table',
					patch: { type: 'character', name: 'Tobin Sennah', slug: 'tobin-sennah', body: 'A groom.' }
				})
			)
		);
		expect(enriched.targetName).toBe('Tobin Sennah');
		expect(enriched.targetType).toBe('character');
	});

	it('leaves the name null when the patch declares none, rather than inventing one', () => {
		const enriched = enrichCandidate(
			candidate(proposalRow({ kind: 'create', patch: { slug: 'nameless' } }))
		);
		expect(enriched.targetName).toBeNull();
	});
});

describe('enrichCandidate, for a proposal that updates an entry', () => {
	it("still reads the patch's own after text and diffs it against the live body", () => {
		const enriched = enrichCandidate({
			proposal: proposalRow({
				kind: 'update',
				trigger: 'save',
				targetEntityId: '00000000-0000-4000-8000-00000000000a',
				patch: { after: 'He is captain again.' }
			}),
			targetEntity: {
				id: '00000000-0000-4000-8000-00000000000a',
				name: 'Aldric Vane',
				slug: 'aldric-vane',
				type: 'character',
				body: 'He was dismissed from the watch.',
				aliases: []
			},
			relatedEntity: null,
			targetPendingName: null,
			relatedPendingName: null,
			relationType: null,
			relationVocab: null,
			draftBase: null,
			mention: null,
			filterType: 'character'
		});
		expect(enriched.targetName).toBe('Aldric Vane');
		expect(enriched.diff.rows.length).toBeGreaterThan(0);
		expect(enriched.diff.rows.some((row) => row.kind !== 'added')).toBe(true);
	});
});

describe('enrichCandidate, for what a propose tool files (LOR-1313)', () => {
	const watch = {
		id: '00000000-0000-4000-8000-00000000000b',
		name: 'Harbour Watch',
		slug: 'harbour-watch',
		type: 'faction' as const,
		body: 'The Harbour Watch keeps the quays of Valdoria.',
		aliases: []
	};
	const statement = {
		id: '00000000-0000-4000-8000-00000000000c',
		key: 'statement',
		label: 'statement',
		inverseLabel: 'statement of'
	};
	const quote = {
		kind: 'entry_quote',
		entityId: watch.id,
		entityName: 'Harbour Watch',
		quote: 'The Harbour Watch keeps the quays of Valdoria.'
	};

	it('carries the origin the proposal was written with, for a card to show', () => {
		for (const origin of ['loremaster', 'import', 'session', 'mcp:Claude']) {
			expect(enrichCandidate(candidate(proposalRow({ origin }))).origin).toBe(origin);
		}
	});

	it('says who in the card’s own words, in both languages, and nothing for the GM’s own', () => {
		const en = messages('en').proposals.diffCard.originLabel;
		const it = messages('it').proposals.diffCard.originLabel;
		expect([en('loremaster'), en('import'), en('session'), en('mcp:Claude')]).toEqual([
			'From the Loremaster',
			'From an import',
			'From a session',
			'From Claude (MCP)'
		]);
		expect([it('loremaster'), it('import'), it('session'), it('mcp:Claude')]).toEqual([
			'Dal Loremaster',
			"Da un'importazione",
			'Da una sessione',
			'Da Claude (MCP)'
		]);
		expect(en('gm')).toBeNull();
		expect(it('gm')).toBeNull();
	});

	it('shows a value claim as its subject, its predicate and its value, with the interval it asks for', () => {
		const enriched = enrichCandidate({
			proposal: proposalRow({
				kind: 'value_claim',
				trigger: 'tool',
				origin: 'mcp:Claude',
				targetEntityId: watch.id,
				relationTypeId: statement.id,
				patch: {
					value: 'has a new harbourmaster',
					lang: 'en',
					validFrom: 2,
					validTo: 4,
					validLabel: 'the second winter'
				},
				evidence: [quote]
			}),
			targetEntity: watch,
			relatedEntity: null,
			targetPendingName: null,
			relatedPendingName: null,
			relationType: statement,
			relationVocab: null,
			draftBase: null,
			mention: null,
			filterType: 'relation'
		});
		expect(enriched).toMatchObject({
			kind: 'value_claim',
			targetName: 'Harbour Watch',
			relationKey: 'statement',
			valueClaim: { value: 'has a new harbourmaster', lang: 'en' },
			timing: { validFrom: 2, validTo: 4, validLabel: 'the second winter' },
			awaitingDiff: false
		});
		expect(enriched.diff.rows).toEqual([]);
	});

	it('leaves the interval null for a claim that asks for none, as every earlier proposal did', () => {
		const enriched = enrichCandidate({
			proposal: proposalRow({ kind: 'relation', trigger: 'import', patch: {} }),
			targetEntity: watch,
			relatedEntity: watch,
			targetPendingName: null,
			relatedPendingName: null,
			relationType: statement,
			relationVocab: null,
			draftBase: null,
			mention: null,
			filterType: 'relation'
		});
		expect(enriched.timing).toBeNull();
		expect(enriched.valueClaim).toBeNull();
	});

	it('reads a quoted sentence as a real channel and a source it could not check as a caveat', () => {
		const cited = enrichCandidate(
			candidate(proposalRow({ trigger: 'tool', kind: 'draft_entity', evidence: [quote] }))
		);
		expect(cited.evidenceCaveat).toBeNull();
		expect(cited.evidenceViews).toEqual([
			{
				quote: quote.quote,
				reason: { kind: 'entryQuote', entryName: 'Harbour Watch', entityId: expect.any(String) }
			}
		]);

		const unchecked = enrichCandidate(
			candidate(
				proposalRow({
					trigger: 'tool',
					kind: 'draft_entity',
					evidence: [
						{
							kind: 'source_quote',
							source: 'Session 5 transcript',
							quote: 'No name at all.',
							verified: false
						}
					]
				})
			)
		);
		expect(unchecked.evidenceCaveat).toBe('sourceUnchecked');
		expect(unchecked.evidenceViews[0]?.reason).toEqual({
			kind: 'sourceQuote',
			source: 'Session 5 transcript',
			verified: false
		});

		const checked = enrichCandidate(
			candidate(
				proposalRow({
					trigger: 'tool',
					kind: 'draft_entity',
					evidence: [
						{
							kind: 'source_quote',
							source: 'transcript-5',
							quote: 'No name at all.',
							verified: true
						}
					]
				})
			)
		);
		expect(checked.evidenceCaveat).toBeNull();
	});

	it('names a tool plan by what it is, not as an edit the GM made', () => {
		const en = messages('en').proposals.provenance;
		expect(en('tool', 'Aldric Vane')).toBe('a tool call about Aldric Vane');
		expect(en('tool', null)).toBe('a tool call');
		expect(messages('it').proposals.provenance('tool', 'Aldric Vane')).toBe(
			'una chiamata di strumento su Aldric Vane'
		);
	});

	it('shows what an accept would do to the entry as it reads now, whatever wrote the draft', () => {
		const before = 'The Watch keeps the quays.\n\nIt is forty strong.\n\nThe bell is cracked.';
		const after = before.replace('the quays', 'the quays and the gates');
		const edit = (overrides: Partial<ProposalRow>, body: string) =>
			enrichCandidate({
				proposal: proposalRow({
					kind: 'update',
					trigger: 'ask',
					targetEntityId: watch.id,
					patch: { before, after },
					...overrides
				}),
				targetEntity: { ...watch, body },
				relatedEntity: null,
				targetPendingName: null,
				relatedPendingName: null,
				relationType: null,
				relationVocab: null,
				draftBase: { body: before, name: null, aliases: null },
				mention: null,
				filterType: 'faction'
			});
		const elsewhere = before.replace('cracked', 'recast');
		expect(edit({}, elsewhere).currentText).toBeNull();
		// The diff is from the entry as it reads now, so the later sentence is not struck out.
		const rows = JSON.stringify(edit({}, elsewhere).diff.rows);
		expect(rows).toContain('gates');
		expect(rows).not.toContain('cracked');
		const moved = before.replace('quays.', 'docks.');
		expect(edit({}, moved).currentText).toBe(moved);
		expect(edit({ outcome: 'accepted' }, moved).currentText).toBeNull();
	});
});
