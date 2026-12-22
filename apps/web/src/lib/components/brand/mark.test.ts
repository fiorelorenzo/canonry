import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Loader from './Loader.svelte';
import Mark from './Mark.svelte';

describe('the circle to complete (RD4)', () => {
	it('closes its opening with three dots from 24px up', () => {
		expect(render(Mark, { props: { size: 24 } }).body.match(/<circle/g)).toHaveLength(3);
	});

	it('draws one short stroke instead of the dots under 24px', () => {
		const { body } = render(Mark, { props: { size: 23 } });
		expect(body).not.toContain('<circle');
		expect(body.match(/<path/g)).toHaveLength(2);
	});

	it('keeps the amber off a control', () => {
		expect(render(Mark, { props: { tone: 'current' } }).body).not.toContain('--color-lore');
		expect(render(Mark, { props: {} }).body).toContain('--color-lore');
	});

	it('says what is being waited for beside the loader', () => {
		const { body } = render(Loader, { props: { label: 'Loading the page' } });
		expect(body).toContain('role="status"');
		expect(body).toContain('Loading the page');
		expect(body).toContain('mark-live');
	});
});
