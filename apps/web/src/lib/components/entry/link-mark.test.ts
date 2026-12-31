import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import LinkMark from './LinkMark.svelte';

const row = (onlyYou: boolean) =>
	render(LinkMark, {
		props: {
			claimIds: ['c1'],
			onlyYou,
			unanswered: false,
			line: 'member of Watch',
			locale: 'en'
		}
	}).body;

describe('“Only you” on a link (guardrail 6)', () => {
	it('draws a lock only on what is already kept', () => {
		expect(row(false)).toContain('Only you');
		expect(row(false)).not.toContain('lucide-lock');
		expect(row(true)).toContain('lucide-lock');
	});
});
