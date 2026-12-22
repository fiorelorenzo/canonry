/**
 * LOR-1603: the server checks the typed name, so the page sent without a script must offer a
 * button that can be pressed.
 */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Delete from './+page.svelte';

describe('the delete page as the server sends it', () => {
	it('lets the form be sent without a script', () => {
		const data = {
			locale: 'en',
			current: { name: 'Valdoria', slug: 'valdoria' },
			isOwner: true,
			derived: [],
			contents: {
				entities: 1,
				pendingProposals: 0,
				media: 0,
				keptAnswers: 0,
				revelations: 0
			}
		};
		const body = render(Delete, { props: { data, form: null } as never }).body;

		const button = body.match(/<button[^>]*type="submit"[^>]*>/)![0];
		expect(button).not.toMatch(/\sdisabled(=""|\s|>)/);
	});
});
