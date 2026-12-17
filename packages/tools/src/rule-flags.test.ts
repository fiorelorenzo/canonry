/**
 * LOR-1306: `open_flags` returns the flags the rules raise over claims beside the model audit's,
 * says which is which, quotes both claims (and the sentence a reading came from), and writes the
 * reason in the caller's language. Its description keeps saying that an empty list is not a
 * statement about the canon (guardrail 7).
 */
import { closeDb, refreshDerivedClaims, type Db } from '@canonry/db';
import { SHIPPED_ENTITY_KIND_ID, claim, entity, proposal } from '@canonry/db/schema';
import { eq } from '@canonry/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import type { ToolContext } from './context.js';
import { READ_TOOLS } from './registry.js';
import { openTestDb } from './test-db.js';
import { contextFor, predicateId, seedWorld, unique, type World } from './test-fixtures.js';

let db: Db;
let world: World;
const ids: Record<string, string> = {};

async function call(ctx: ToolContext, name: string, input: unknown): Promise<any> {
	const tool = toAiSdkTools(READ_TOOLS, ctx)[name];
	if (!tool?.execute) throw new Error(`no executable tool "${name}"`);
	return tool.execute(input as never, { toolCallId: 'test', messages: [] } as never);
}

const SENTENCE = 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.';

beforeAll(async () => {
	db = openTestDb();
	world = await seedWorld(db);
	const make = async (name: string, kind: keyof typeof SHIPPED_ENTITY_KIND_ID) => {
		const [row] = await db
			.insert(entity)
			.values({
				universeId: world.universeId,
				kindId: SHIPPED_ENTITY_KIND_ID[kind],
				name,
				slug: unique(name.toLowerCase())
			})
			.returning({ id: entity.id });
		ids[name] = row!.id;
	};
	await make('Mira Tane', 'character');
	await make('Dunmere', 'place');
	await make('Brack', 'place');
	const locatedIn = await predicateId(db, 'located_in');
	const base = {
		universeId: world.universeId,
		predicateId: locatedIn,
		authorKind: 'human' as const
	};
	await db.insert(claim).values({
		...base,
		subjectEntityId: ids['Mira Tane']!,
		objectEntityId: ids.Dunmere!,
		sourceKind: 'gm',
		validFrom: 1,
		validTo: 4
	});
	await db.insert(claim).values({
		...base,
		subjectEntityId: ids['Mira Tane']!,
		objectEntityId: ids.Brack!,
		sourceKind: 'reading',
		sourceRevisionId: world.aldricRevisionId,
		spanStart: 0,
		spanEnd: SENTENCE.length,
		validFrom: 3
	});
	await refreshDerivedClaims(db, world.universeId, {
		entityIds: [ids['Mira Tane']!, ids.Dunmere!, ids.Brack!]
	});
});

afterAll(async () => {
	await closeDb(db);
});

describe('open_flags over claims', () => {
	it('lists the flag the rules raised beside the audit one, each with its source', async () => {
		const result = await call(contextFor(world, 'owner'), 'open_flags', {});
		expect(result.flags.map((f: { source: string }) => f.source).sort()).toEqual([
			'model_audit',
			'rules'
		]);
		const audit = result.flags.find((f: { source: string }) => f.source === 'model_audit');
		expect(audit).toMatchObject({ id: world.proposals.flag, rule: null });
		expect(audit.statements[0]).toMatchObject({ claim: null, saidBy: null });
	});

	it('quotes both claims: the reading with its sentence and span, the assertion with who said it', async () => {
		const result = await call(contextFor(world, 'owner'), 'open_flags', { entry: ids.Brack });
		expect(result.flags).toHaveLength(1);
		const [flag] = result.flags;
		expect(flag).toMatchObject({
			source: 'rules',
			rule: 'two_places',
			reason:
				'Mira Tane is placed in Dunmere and in Brack from session 3 to session 4, and neither is part of the other.'
		});
		expect(flag.statements).toEqual([
			{
				entry: expect.objectContaining({ name: 'Mira Tane' }),
				statement: 'Mira Tane \u201clocated in\u201d Dunmere from session 1 to session 4',
				span: null,
				claim: 'Mira Tane \u201clocated in\u201d Dunmere from session 1 to session 4',
				saidBy: 'Asserted by the GM'
			},
			{
				entry: expect.objectContaining({ id: world.e.aldric, name: 'Aldric Vane' }),
				statement: SENTENCE,
				span: { start: 0, end: SENTENCE.length },
				claim: 'Mira Tane \u201clocated in\u201d Brack from session 3',
				saidBy: 'Read from the text'
			}
		]);
	});

	it('writes the reason in the caller\u2019s language', async () => {
		const [flag] = (
			await call(contextFor(world, 'owner', { locale: 'it' }), 'open_flags', { entry: ids.Brack })
		).flags;
		expect(flag.reason).toBe(
			'Mira Tane risulta in Dunmere e in Brack dalla sessione 3 alla sessione 4, e nessuno dei due fa parte dell\u2019altro.'
		);
		expect(flag.statements[0].saidBy).toBe('Indicato dal GM');
	});

	it('names every entry as it is named now: a rename needs no write to the flag', async () => {
		await db.update(entity).set({ name: 'Brack Harbour' }).where(eq(entity.id, ids.Brack!));
		await db.update(entity).set({ name: 'Mira of Tane' }).where(eq(entity.id, ids['Mira Tane']!));
		const [flag] = (await call(contextFor(world, 'owner'), 'open_flags', { entry: ids.Brack }))
			.flags;
		expect(flag.reason).toBe(
			'Mira of Tane is placed in Dunmere and in Brack Harbour from session 3 to session 4, and neither is part of the other.'
		);
		expect(flag.statements[1].claim).toBe(
			'Mira of Tane \u201clocated in\u201d Brack Harbour from session 3'
		);
		expect(flag.statements[0].entry).toBeDefined();
	});

	it('does not list a flag the GM dismissed or the rules stopped raising', async () => {
		const [row] = await db
			.select({ id: proposal.id })
			.from(proposal)
			.where(eq(proposal.targetEntityId, ids['Mira Tane']!));
		await db.update(proposal).set({ outcome: 'rejected' }).where(eq(proposal.id, row!.id));
		const result = await call(contextFor(world, 'owner'), 'open_flags', { entry: ids.Brack });
		expect(result.flags).toEqual([]);
	});

	it('says in its description that an empty list proves nothing about the canon', () => {
		const description = READ_TOOLS.find((t) => t.name === 'open_flags')!.description;
		expect(description).toContain('never that the canon is consistent');
		expect(description).toContain('a flag is a question, not a verdict');
	});

	it('is the GM\u2019s: a viewer is refused', async () => {
		await expect(call(contextFor(world, 'viewer'), 'open_flags', {})).rejects.toMatchObject({
			code: 'forbidden'
		});
	});
});
