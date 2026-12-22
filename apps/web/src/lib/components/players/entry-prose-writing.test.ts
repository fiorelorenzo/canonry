/**
 * LOR-1597: where text is being written (the editor's preview), a name no entry goes by is
 * plain text. A link there would leave the page and lose what has not been saved.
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
	it('stays plain while the text is being written', () => {
		const body = render(EntryProseWithSecrets, { props: { ...props, writing: true } }).body;
		expect(body).toContain('mention-unresolved');
		expect(body).not.toContain('entries/new');
	});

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
