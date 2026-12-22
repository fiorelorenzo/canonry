import { beforeEach, describe, expect, it } from 'vitest';
import { newTurn } from '#lib/ask/turns.ts';
import { quickAskState, scopeConversation } from './quick-ask-state.svelte.ts';

function askedSomething() {
	quickAskState.turns = [newTurn('t1', 'Who knows the harbour?', 'normal')];
	quickAskState.open = true;
	return quickAskState.conversationId;
}

describe('a conversation belongs to one account and one world', () => {
	beforeEach(() => {
		scopeConversation(null, null);
		scopeConversation('gm', 'valdoria');
	});

	it('stays through the pages of its world and the account pages', () => {
		const id = askedSomething();
		scopeConversation('gm', 'valdoria');
		scopeConversation('gm', null);
		scopeConversation('gm', 'valdoria');
		expect(quickAskState.turns).toHaveLength(1);
		expect(quickAskState.conversationId).toBe(id);
	});

	it('does not follow into another world, not even through an account page', () => {
		const id = askedSomething();
		scopeConversation('gm', null);
		scopeConversation('gm', 'forgotten-realms');
		expect(quickAskState.turns).toEqual([]);
		expect(quickAskState.conversationId).not.toBe(id);
		expect(quickAskState.open).toBe(false);
	});

	it('does not survive signing out, nor reach the next account', () => {
		askedSomething();
		scopeConversation(null, null);
		expect(quickAskState.turns).toEqual([]);

		scopeConversation('gm', 'valdoria');
		askedSomething();
		scopeConversation('other', 'valdoria');
		expect(quickAskState.turns).toEqual([]);
	});
});
