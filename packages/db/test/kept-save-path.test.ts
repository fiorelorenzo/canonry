// LOR-1979: the save path of a drafted proposal refuses an open sentence that says a fenced one.
import { stripSecretsForPlayers } from '@canonry/lang';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	createProposalPlan,
	openKeptPassages,
	openLinks,
	getProposal,
	recordProposalDiff,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

const SECRET = 'La Casa dei Mercanti paga in segreto Aldric Vane per non vedere.';
const BODY = 'Aldric Vane è stato cacciato dalla guardia.';

describe('the save path of a draft', () => {
	let db: Db;
	beforeAll(() => {
		db = testDb();
	});
	afterAll(async () => {
		await closeDb(db);
	});

	async function world() {
		const u = await insertHomebrewUniverse(db);
		const entry = async (name: string, body: string) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name,
					slug: unique('entry'),
					body
				})
				.returning();
			return row!;
		};
		await entry('La Casa dei Mercanti', `Una banca.\n\n:::secret\n${SECRET}\n:::`);
		const aldric = await entry('Aldric Vane', BODY);
		return { u, aldric };
	}

	async function planned(after?: string) {
		const { u, aldric } = await world();
		const { proposals } = await createProposalPlan(db, {
			universeId: u.id,
			trigger: 'save',
			summary: 'One entry.',
			candidateCap: 1,
			estimatedCredits: 1,
			candidates: [
				{
					kind: 'update',
					targetEntityId: aldric.id,
					rationale: 'He is paid.',
					evidence: [],
					rank: 0,
					...(after === undefined ? {} : { patch: { summary: 's', before: BODY, after } })
				}
			]
		});
		return { u, aldric, row: proposals[0]! };
	}

	const shown = (patch: unknown) => stripSecretsForPlayers((patch as { after: string }).after);

	it('writes a sentence that says a secret under the secrets, on both writes', async () => {
		const open = `${BODY} ${SECRET}`;
		const arrived = await planned(open);
		expect(shown(arrived.row.patch)).toBe(BODY);

		const later = await planned();
		const recorded = await recordProposalDiff(db, {
			proposalId: later.row.id,
			patch: { summary: 's', before: BODY, after: open },
			provider: 'test',
			modelId: 'test',
			credits: 1
		});
		expect(shown(recorded.patch)).toBe(BODY);
		expect((recorded.patch as { after: string }).after).toContain(`:::secret\n${SECRET}\n:::`);
	});

	it("keeps an open copy of the entry's own secret", async () => {
		const { u, aldric } = await world();
		const body = `${BODY}\n\n:::secret\nÈ al soldo della banca da un anno.\n:::`;
		await db.update(entity).set({ body }).where(eq(entity.id, aldric.id));
		const { proposals } = await createProposalPlan(db, {
			universeId: u.id,
			trigger: 'ask',
			summary: 'One entry.',
			candidateCap: 1,
			estimatedCredits: 1,
			candidates: [
				{
					kind: 'update',
					targetEntityId: aldric.id,
					rationale: 'Asked.',
					evidence: [],
					rank: 0,
					patch: {
						summary: 's',
						before: body,
						after: `${body}\n\nÈ al soldo della banca da un anno.`
					}
				}
			]
		});
		expect(shown(proposals[0]!.patch)).toBe(BODY);
	});

	it('writes it in the open once the GM asks, and only then', async () => {
		const { u, row } = await planned(`${BODY} ${SECRET}`);
		await openKeptPassages(db, { universeId: u.id, proposalId: row.id });
		expect(shown((await getProposal(db, u.id, row.id))!.patch)).toContain(SECRET);
	});

	it("leaves the GM's own proposal as they wrote it", async () => {
		const { u, aldric } = await world();
		const { proposals } = await createProposalPlan(db, {
			universeId: u.id,
			trigger: 'manual',
			origin: 'gm',
			summary: 'Mine.',
			candidateCap: 1,
			estimatedCredits: 0,
			candidates: [
				{
					kind: 'update',
					targetEntityId: aldric.id,
					rationale: 'Mine.',
					evidence: [],
					rank: 0,
					patch: { summary: 's', before: BODY, after: `${BODY} ${SECRET}` }
				}
			]
		});
		expect(shown(proposals[0]!.patch)).toContain(SECRET);
	});

	// What the writer of open text is told of (guardrail 6).
	it('tells of no link read from a secret, kept to the GM, or to an entry that is', async () => {
		const u = await insertHomebrewUniverse(db);
		const entry = async (
			name: string,
			body = '',
			visibility: 'gm_only' | 'revealable' = 'revealable'
		) =>
			(
				await db
					.insert(entity)
					.values({
						universeId: u.id,
						kindId: SHIPPED_ENTITY_KIND_ID.character,
						name,
						slug: unique('entry'),
						body,
						visibility
					})
					.returning()
			)[0]!;
		const said = 'Sennah feeds Aldric.';
		const whispered = 'Sennah informs for Corvin.';
		const body = `${said}\n\n:::secret\n${whispered}\n:::`;
		const sennah = await entry('Sennah', body);
		const aldric = await entry('Aldric');
		const corvin = await entry('Corvin');
		const iselde = await entry('Iselde');
		const hidden = await entry('Voss', '', 'gm_only');
		const [read] = await db
			.insert(revision)
			.values({
				universeId: u.id,
				entityId: sennah.id,
				authorKind: 'human',
				name: sennah.name,
				aliases: [],
				body
			})
			.returning();
		const [ties] = await db
			.insert(relationType)
			.values({
				universeId: u.id,
				key: unique('knows'),
				label: 'knows',
				cardinality: 'many_to_many',
				inverseLabel: 'is known by',
				allowedFrom: ['character'],
				allowedTo: ['character']
			})
			.returning();
		const link = (
			object: { id: string },
			over: Partial<typeof claim.$inferInsert> = {}
		): typeof claim.$inferInsert => ({
			universeId: u.id,
			predicateId: ties!.id,
			subjectEntityId: sennah.id,
			objectEntityId: object.id,
			sourceKind: 'gm',
			authorKind: 'human',
			gmOnly: false,
			...over
		});
		const from = (sentence: string) => ({
			sourceRevisionId: read!.id,
			spanStart: body.indexOf(sentence),
			spanEnd: body.indexOf(sentence) + sentence.length
		});
		await db
			.insert(claim)
			.values([
				link(aldric, from(said)),
				link(corvin, from(whispered)),
				link(iselde, { gmOnly: true }),
				link(hidden)
			]);

		const told = await openLinks(db, u.id, sennah.id);
		expect(told.map((tie) => tie.toId)).toEqual([aldric.id]);
	});
});
