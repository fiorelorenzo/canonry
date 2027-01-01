/** LOR-2256: what a turn, the field and the folded bar draw, and what they never do. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { cardsByTurn, newTurn, type Turn } from '#lib/ask/turns.ts';
import { namesOf } from './entry-links.svelte.ts';
import AskField from './AskField.svelte';
import TurnView from './TurnView.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn(), refreshAll: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/w/valdoria'), data: { locale: 'it' } }
}));

const names = namesOf([
	{
		name: 'Corvin Ashe',
		slug: 'corvin-ashe',
		aliases: [],
		kind: 'character',
		onlyYou: false,
		updatedAt: new Date(0)
	}
]);

function turn(over: Partial<Turn>): Turn {
	return {
		...newTurn('t1', 'Who owes whom?', 'normal'),
		asking: false,
		answer: 'Everybody owes Corvin Ashe.',
		sourcesSeen: true,
		sources: [
			{
				kind: 'own_canon',
				entityId: 'a',
				entityName: 'Corvin Ashe',
				entitySlug: 'corvin-ashe',
				statement: 'He holds the debts.'
			}
		],
		proposals: [],
		...over
	};
}

const drawn = (over: Partial<Turn>) => {
	const one = turn(over);
	return render(TurnView, {
		props: {
			turn: one,
			cards: cardsByTurn([one]).get(one.id)!,
			names,
			universeSlug: 'valdoria',
			locale: 'it',
			aiEnabled: true,
			askCredits: 2,
			periodEnd: null,
			latest: true,
			busy: false,
			onAsk: () => {},
			onRetry: () => {}
		}
	}).body;
};

describe('a turn', () => {
	it('names the entry with its kind and a way to it', () => {
		expect(drawn({})).toMatch(
			/<a href="\/w\/valdoria\/e\/corvin-ashe"[^>]*data-kind="character"[^]*?Corvin Ashe(?:<!--[^>]*-->|<\/span>)*<\/a>/
		);
	});

	it('shows no source and no action until the answer is finished', () => {
		const arriving = drawn({ asking: true });
		expect(arriving).not.toContain('data-sources');
		expect(arriving).not.toContain('data-answer-actions');
		expect(arriving).not.toContain('He holds the debts.');
	});

	it('puts the question, then the answer, then what it proposes, then sources, then actions', () => {
		const body = drawn({
			proposals: [
				{
					proposalId: 'p1',
					planId: null,
					kind: 'draft_entity',
					redirected: false,
					entityName: 'Tibalt Crowe',
					entitySlug: 'tibalt-crowe',
					summary: ''
				}
			]
		});
		const at = [
			'Who owes whom?',
			'data-answer=""',
			'Preparo quello che propone',
			'data-sources',
			'data-answer-actions'
		].map((mark) => body.indexOf(mark));
		expect(at.every((index) => index >= 0)).toBe(true);
		expect(at).toEqual([...at].sort((a, b) => a - b));
	});

	it('offers no second asking under a kept turn, which may have drafted', () => {
		expect(drawn({ record: [] })).not.toContain('Più a fondo');
	});

	it('folds the sentences behind their chips', () => {
		const body = drawn({});
		expect(body).toContain('aria-expanded="false"');
		expect(body).not.toContain('He holds the debts.');
	});

	it('asks again shorter or deeper, but not where it drafted something', () => {
		expect(drawn({})).toContain('Più a fondo');
		expect(
			drawn({
				proposals: [
					{
						proposalId: 'p1',
						planId: null,
						kind: 'draft_entity',
						redirected: false,
						entityName: 'x',
						entitySlug: 'x',
						summary: ''
					}
				]
			})
		).not.toContain('Più a fondo');
	});
});

describe('the field', () => {
	it('shows the price as a number, never a sentence, and its send button is off while empty', () => {
		const body = render(AskField, {
			props: {
				presence: { face: 'idle', sentence: 'Pronto.' },
				locale: 'it',
				open: true,
				search: false,
				sendable: false,
				credits: 2,
				placeholder: 'Chiedi qualcosa',
				label: 'Loremaster',
				sendLabel: 'Chiedi',
				onSubmit: () => {}
			}
		}).body;
		expect(body).toMatch(/<span aria-hidden="true">2<\/span>/);
		expect(body).not.toMatch(/costa/i);
		expect(body).toContain('aria-disabled="true"');
	});
});

describe('the page beside the field', () => {
	const source = (path: string) =>
		readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf-8');

	it('has no panel: the field is the one surface', () => {
		const bar = source('../command/OneField.svelte');
		expect(bar).not.toContain('<aside');
		expect(source('../shell/AppShell.svelte')).not.toContain('LoremasterPane');
	});

	it('folds without starting the conversation again, which only "New" does', () => {
		const bar = source('../command/OneField.svelte');
		const fold = bar.slice(
			bar.indexOf('async function fold('),
			bar.indexOf('function sendQuestion')
		);
		expect(fold).not.toContain('startConversation');
		expect(bar.match(/startConversation\(\)/g)).toHaveLength(1);
	});
});
