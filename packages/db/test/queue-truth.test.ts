/**
 * What the queue promises on an accept and on a reject: a marked sentence reaches canon kept from
 * players, a question about a link type goes with its only link, and a name an entry goes by is
 * not asked about again.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stripSecretsForPlayers } from '@canonry/lang';
import {
	acceptProposal,
	cardMarks,
	closeDb,
	eq,
	rejectProposal,
	reopenProposal,
	settlePlot,
	undoAcceptedProposal,
	type Db
} from '../src/index.js';
import { entity, proposal } from '../src/schema/index.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('what an accept and a reject settle', () => {
	let db: Db;
	let universeId: string;

	beforeAll(async () => {
		db = testDb();
		universeId = (await insertHomebrewUniverse(db)).id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function add(
		values: Partial<typeof proposal.$inferInsert> & {
			kind: 'create' | 'draft_entity' | 'relation_type_new';
		}
	) {
		const [row] = await db
			.insert(proposal)
			.values({
				universeId,
				trigger: 'import',
				patch: {},
				rationale: 'r',
				evidence: {},
				...values
			})
			.returning();
		return row!.id;
	}

	const newEntry = (name: string, body = 'Drafted.', extra: object = {}) =>
		add({
			kind: 'create',
			patch: { type: 'character', name, slug: unique('e'), aliases: [], body, ...extra }
		});

	const outcomeOf = async (id: string) =>
		(await db.select().from(proposal).where(eq(proposal.id, id)))[0]!;

	const bodyOf = async (name: string) =>
		(await db.select().from(entity).where(eq(entity.name, name)))[0]!.body;

	const SECRET = 'SEGRETO, solo per il GM: fu lui a spegnere il faro.';
	const LIT = 'Vuole riaccendere il faro.';

	it('keeps a marked sentence, and a line that says it is secret, from players', async () => {
		const name = unique('Corvo');
		const id = await newEntry(name, `Veste di grigio. ${LIT}\n\n${SECRET}`, { plot: [LIT] });
		expect(cardMarks((await outcomeOf(id)).patch).hidden).toEqual([LIT, SECRET]);
		await acceptProposal(db, { proposalId: id });
		const body = await bodyOf(name);
		expect(stripSecretsForPlayers(body)).toBe('Veste di grigio.');
		expect(body).toContain(LIT);
		expect(body).toContain(SECRET);
	});

	it('keeps a line written as a secret, whatever the GM presses on the card', async () => {
		const name = unique('Ilario');
		const id = await newEntry(name, `Rema di notte.\n\n${SECRET}`);
		const kept = { hidden: [SECRET], shown: [], fixed: true };
		await settlePlot(db, { universeId, proposalId: id, choice: 'show' });
		expect(cardMarks((await outcomeOf(id)).patch)).toEqual(kept);
		await acceptProposal(db, { proposalId: id });
		expect(stripSecretsForPlayers(await bodyOf(name))).toBe('Rema di notte.');
	});

	it('leaves in the open what the GM opened, and takes it back', async () => {
		const name = unique('Ilario');
		const id = await newEntry(name, `Rema di notte. ${LIT}`, { plot: [LIT] });
		await settlePlot(db, { universeId, proposalId: id, choice: 'show' });
		expect(cardMarks((await outcomeOf(id)).patch)).toEqual({ hidden: [], shown: [LIT] });
		await settlePlot(db, { universeId, proposalId: id, choice: 'keep' });
		expect(cardMarks((await outcomeOf(id)).patch)).toEqual({ hidden: [LIT], shown: [] });
		await settlePlot(db, { universeId, proposalId: id, choice: 'show' });
		await acceptProposal(db, { proposalId: id });
		expect(stripSecretsForPlayers(await bodyOf(name))).toContain(LIT);
	});

	const typeQuestion = (ends: [string, string][]) =>
		add({
			kind: 'relation_type_new',
			patch: {
				kind: 'relation_type_new',
				label: unique('tie'),
				relations: ends.map(([from, to]) => ({ fromProposalId: from, toProposalId: to }))
			}
		});

	it('drops a link type whose only link fell with a rejected entry, and brings it back', async () => {
		const lamp = await newEntry(unique('Faro'));
		const wreck = await newEntry(unique('Naufragio'));
		const keeper = await newEntry(unique('Custode'));
		const only = await typeQuestion([[lamp, wreck]]);
		const other = await typeQuestion([
			[lamp, wreck],
			[keeper, lamp]
		]);
		await rejectProposal(db, { universeId, proposalId: wreck });
		expect(await outcomeOf(only)).toMatchObject({
			outcome: 'superseded',
			rejectReason: 'endpoint_rejected'
		});
		expect((await outcomeOf(other)).outcome).toBe('pending');
		await reopenProposal(db, { universeId, proposalId: wreck });
		expect((await outcomeOf(only)).outcome).toBe('pending');
	});

	it('does not ask for a name an accepted entry goes by, and asks again after an undo', async () => {
		const name = unique('Gilda');
		const asked = await add({
			kind: 'draft_entity',
			trigger: 'save',
			patch: { type: 'faction', name, slug: unique('g'), aliases: [] },
			evidence: []
		});
		const imported = await newEntry(name);
		await acceptProposal(db, { proposalId: imported });
		expect((await outcomeOf(asked)).outcome).toBe('superseded');
		await undoAcceptedProposal(db, { universeId, proposalId: imported });
		expect((await outcomeOf(asked)).outcome).toBe('pending');
	});
});
