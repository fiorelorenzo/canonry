/**
 * LOR-1597: where an unresolved name leads, and what of it the players are told.
 */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import EntryProseWithSecrets from './EntryProseWithSecrets.svelte';

const props = {
	body: 'He drinks at [[The Rusty Anchor]].\n\n:::secret\nAnd at [[Nowhere]].\n:::',
	universeSlug: 'u',
	mentionTargets: [],
	publicMentionTargets: [],
	locale: 'en' as const
};

describe('an unresolved mention', () => {
	it('leads to writing it where the entry is read', () => {
		const body = render(EntryProseWithSecrets, { props }).body;
		expect(body).toContain('/w/u/entries/new?name=Nowhere');
	});
});

describe('the players’ view of a name no entry of theirs goes by', () => {
	it('is the plain words, with nothing that says a hidden entry may be behind it', () => {
		const body = render(EntryProseWithSecrets, { props: { ...props, view: 'player' } }).body;
		expect(body).toContain('<p>He drinks at The Rusty Anchor.</p>');
		expect(body).not.toContain('mention');
	});
});
