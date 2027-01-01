/** LOR-1321: "is this the same as X?" on a card a played session filed, answered "the same". */
import { randomUUID } from 'node:crypto';
import { createEntity, createProposalPlan, eq } from '@canonry/db';
import { entity, universe, user } from '@canonry/db/schema';
import { describe, expect, it } from 'vitest';
import { db } from './db.ts';
import { acceptAnyProposalForUniverse } from './proposals.ts';

describe('a near name heard at a session', () => {
	it('lands on the entry the GM says it is, which keeps the name heard', async () => {
		const userId = randomUUID();
		await db()
			.insert(user)
			.values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
		const [world] = await db()
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Table', slug: `same-${userId}`, kind: 'homebrew' })
			.returning();
		const bram = await createEntity(db(), {
			universeId: world!.id,
			type: 'character',
			name: 'Bram'
		});
		const { proposals } = await createProposalPlan(db(), {
			universeId: world!.id,
			trigger: 'tool',
			origin: 'session',
			summary: '',
			candidateCap: null,
			estimatedCredits: 0,
			candidates: [
				{
					kind: 'draft_entity',
					targetEntityId: null,
					rationale: '',
					evidence: { items: [], ambiguousCandidateIds: [bram.id] },
					patch: {
						type: 'character',
						name: 'Brann',
						slug: 'brann',
						aliases: [],
						body: 'An innkeeper.'
					},
					rank: 0
				}
			]
		});

		await acceptAnyProposalForUniverse(db(), world!.id, proposals[0]!.id, userId, {
			sameAsId: bram.id
		});

		const [after] = await db().select().from(entity).where(eq(entity.id, bram.id));
		expect(after!.aliases.map((alias) => alias.text)).toContain('Brann');
		expect(after!.body).toContain('An innkeeper.');
		const entries = await db().select().from(entity).where(eq(entity.universeId, world!.id));
		expect(entries).toHaveLength(1);
	});
});
