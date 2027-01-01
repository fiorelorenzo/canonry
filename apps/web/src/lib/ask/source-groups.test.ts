/** LOR-2256: one chip per entry, those the answer names first, no sentence lost (guardrail 3). */
import { describe, expect, it } from 'vitest';
import { sourceGroups } from './source-groups.ts';
import { liveSource } from './turns.ts';
import type { AskSource } from './stream.ts';

const own = (slug: string, statement: string): AskSource => ({
	kind: 'own_canon',
	entityId: slug,
	entityName: slug,
	entitySlug: slug,
	statement
});

describe('the sources of an answer', () => {
	it('groups by entry and page, named ones first in the order the answer names them', () => {
		const groups = sourceGroups(
			[
				own('inn', 'The inn is old.'),
				own('ashe', 'Ashe lends.'),
				{ kind: 'rules_page', pageId: 'r1', pageTitle: 'Debts', statement: 'A debt doubles.' },
				own('inn', 'The inn is warm.'),
				own('guard', 'The guard sleeps.')
			].map((source) => liveSource(source as AskSource, 0)),
			['guard', 'ashe']
		);
		expect(groups.map((group) => group.name)).toEqual(['guard', 'ashe', 'inn', 'Debts']);
		expect(groups[2]!.statements).toEqual(['The inn is old.', 'The inn is warm.']);
		expect(groups[3]!.rulesPage).toEqual({ id: 'r1' });
	});
});
