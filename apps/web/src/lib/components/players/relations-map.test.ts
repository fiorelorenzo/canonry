import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import type { PublicRelationRow } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import PublicRelationsList from './PublicRelationsList.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));

const neighbour = (id: string, type: string, rootKind: 'character' | 'place') =>
	({
		key: 'knows',
		label: 'knows',
		direction: 'from',
		other: { id, name: id, slug: id, type, rootKind, status: 'full' }
	}) as PublicRelationRow;

describe('the map over an entry’s known links', () => {
	it('stays, with every symbol, when a neighbour is of a kind the GM made', () => {
		const { body } = render(PublicRelationsList, {
			props: {
				relations: [
					neighbour('Sennah', 'oathsworn', 'character'),
					neighbour('Cairnmouth', 'place', 'place')
				],
				universeSlug: 'reach',
				locale: 'en',
				entry: { name: 'Aldric', kind: 'character' }
			}
		});
		expect(body).toContain(`role="img" aria-label="${messages('en').players.relationsHeading}"`);
		expect(body.match(/<li[\s\S]*?<svg/g)).toHaveLength(2);
	});
});
