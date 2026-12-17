/**
 * LOR-1313: `propose_entry`, `propose_edit` and `propose_claim`, through the AI SDK adapter against
 * Postgres. What is held here is the card's acceptance and the guardrails behind it:
 *
 * - guardrail 3: a call without evidence, or with a quote that is not in the text, fails; evidence is
 *   checked against what the caller can read, so it cannot be used to read the rest;
 * - guardrail 1: a call writes a proposal and nothing in canon (`entity`, `revision`, `claim`), and
 *   the proposal becomes canon only through `acceptProposal`, the one accept path, which writes an
 *   entry, an edit or one claim, a value claim included;
 * - guardrail 2: the origin of the call is stored on the proposal, whoever called;
 * - a caller who is not the GM proposes only against what it can read: a hidden entry answers like a
 *   missing one, an undiscovered one is refused by name, a secret cannot be targeted or learnt of;
 * - a claim fits its predicate (domain, range, value type, interval) or is refused with the reason.
 */
import { generateText, stepCountIs } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import {
	acceptProposal,
	closeDb,
	eq,
	ProposalClaimRefusedError,
	ProposalStaleError,
	sessionsForUniverse,
	sql,
	type Db
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	proposal,
	relationType,
	revelation,
	revision
} from '@canonry/db/schema';
import { mcpOrigin } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import type { ToolContext, ToolOrigin } from './context.js';
import { ALL_TOOLS, PROPOSE_TOOLS, READ_TOOLS, toolsForScopes } from './registry.js';
import { openTestDb } from './test-db.js';
import { SECRET_SENTENCE, contextFor, seedWorld, unique, type World } from './test-fixtures.js';
import { ToolError } from './tool.js';
import { z } from 'zod';

let db: Db;
let world: World;

beforeAll(async () => {
	db = openTestDb();
	world = await seedWorld(db);
});

afterAll(async () => {
	await closeDb(db);
});

type Executable = (input: unknown, options: unknown) => Promise<unknown>;

/** One tool call as the Loremaster makes it: through the AI SDK adapter. */
async function call(
	ctx: ToolContext,
	name: string,
	input: Record<string, unknown>
): Promise<Record<string, unknown> & { proposalId: string }> {
	const tools = toAiSdkTools(PROPOSE_TOOLS, ctx);
	return (await (tools[name]!.execute as Executable)(input, {
		toolCallId: 't',
		messages: []
	})) as Record<string, unknown> & { proposalId: string };
}

async function refusal(
	ctx: ToolContext,
	name: string,
	input: Record<string, unknown>
): Promise<ToolError> {
	const err = await call(ctx, name, input).then(
		() => undefined,
		(e: unknown) => e
	);
	expect(err, `${name} should have been refused`).toBeInstanceOf(ToolError);
	return err as ToolError;
}

const ALDRIC_SENTENCE = 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.';
const WATCH_SENTENCE = 'The Harbour Watch keeps the quays of Valdoria.';

const entryEvidence = (quote = ALDRIC_SENTENCE, entry = world.e.aldric) => [
	{ type: 'entry', entry, quote }
];

const gm = () => contextFor(world, 'owner', { origin: mcpOrigin('Claude') });
const table = () => contextFor(world, 'viewer', { origin: mcpOrigin('ChatGPT') });

async function storedProposal(id: string) {
	const [row] = await db.select().from(proposal).where(eq(proposal.id, id));
	return row!;
}

describe('the propose tools as a registry', () => {
	it('names the three tools, under canon:propose, writing but never destroying', () => {
		expect(PROPOSE_TOOLS.map((t) => t.name)).toEqual([
			'propose_entry',
			'propose_edit',
			'propose_claim'
		]);
		for (const definition of PROPOSE_TOOLS) {
			expect(definition.scope, definition.name).toBe('canon:propose');
			expect(definition.annotations, definition.name).toEqual({
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false
			});
			expect(definition.description, definition.name).toMatch(/proposal/i);
			expect(definition.description, definition.name).toMatch(/evidence/i);
			expect(() => z.toJSONSchema(definition.inputSchema, { io: 'input' })).not.toThrow();
			expect(() => z.toJSONSchema(definition.outputSchema, { io: 'output' })).not.toThrow();
		}
		expect(ALL_TOOLS.map((t) => t.name)).toEqual([
			...READ_TOOLS.map((t) => t.name),
			...PROPOSE_TOOLS.map((t) => t.name)
		]);
	});

	it('offers them only to a caller holding canon:propose', () => {
		expect(toolsForScopes(ALL_TOOLS, ['canon:read'])).toEqual([...READ_TOOLS]);
		expect(toolsForScopes(ALL_TOOLS, ['canon:propose'])).toEqual([...PROPOSE_TOOLS]);
	});

	it('requires evidence in the schema a model is shown', () => {
		for (const definition of PROPOSE_TOOLS) {
			const schema = z.toJSONSchema(definition.inputSchema, { io: 'input' }) as unknown as {
				required: string[];
				properties: { evidence: { minItems: number } };
			};
			expect(schema.required, definition.name).toContain('evidence');
			expect(schema.properties.evidence.minItems, definition.name).toBeGreaterThanOrEqual(1);
		}
	});
});

describe('guardrail 3: evidence is required, and checked', () => {
	const calls = (): Array<[string, Record<string, unknown>]> => [
		[
			'propose_entry',
			{ name: 'The Sable Winter', kind: 'event', body: 'A winter.', summary: 'A new event.' }
		],
		[
			'propose_edit',
			{
				entry: world.e.aldric,
				changes: [{ type: 'append', text: 'More.' }],
				summary: 'More.'
			}
		],
		[
			'propose_claim',
			{
				subject: world.e.watch,
				predicate: 'employs',
				object: { kind: 'entry', entry: world.e.aldric },
				summary: 'Employs.'
			}
		]
	];

	it('refuses a call with no evidence, or with an empty list, and writes nothing', async () => {
		const mine = () =>
			db
				.select({ id: proposal.id })
				.from(proposal)
				.where(eq(proposal.universeId, world.universeId));
		const before = await mine();
		for (const [name, input] of calls()) {
			for (const evidence of [undefined, []]) {
				const err = await refusal(gm(), name, { ...input, evidence });
				expect(err.code, name).toBe('invalid_input');
				expect(err.message, name).toContain('evidence');
			}
		}
		expect(await mine()).toHaveLength(before.length);
	});

	it('refuses a quote that is not in the entry, a paraphrase included', async () => {
		const input = {
			name: unique('Quoted'),
			kind: 'place',
			body: 'A place.',
			summary: 'New.'
		};
		for (const quote of [
			'Aldric Vane was fired from the Harbour Watch after the Sable Winter.',
			'Aldric was dismissed from the watch after the winter.'
		]) {
			const err = await refusal(gm(), 'propose_entry', {
				...input,
				evidence: entryEvidence(quote)
			});
			expect(err.code).toBe('invalid_input');
			expect(err.message).toContain('the quote is not in "Aldric Vane"');
		}
		const missing = await refusal(gm(), 'propose_entry', {
			...input,
			evidence: entryEvidence(ALDRIC_SENTENCE, 'no-such-entry')
		});
		expect(missing.message).toContain('no entry "no-such-entry"');
	});

	it('takes a sentence however the whitespace and the mention brackets fall, and stores it as it is', async () => {
		const filed = await call(gm(), 'propose_entry', {
			name: unique('Ledger'),
			kind: 'faction',
			body: 'The Ledger.',
			summary: 'New.',
			evidence: [
				{ type: 'entry', entry: world.e.aldric, quote: 'He   now serves\nthe [[Ashen Ledger]].' },
				{ type: 'entry', entry: world.e.aldric, quote: 'He now serves the Ashen Ledger.' },
				{ type: 'entry', entry: world.e.watch, quote: WATCH_SENTENCE }
			]
		});
		const row = await storedProposal(filed.proposalId);
		expect(row.evidence).toEqual([
			{
				kind: 'entry_quote',
				entityId: world.e.aldric,
				entityName: 'Aldric Vane',
				quote: 'He now serves the Ashen Ledger.'
			},
			{
				kind: 'entry_quote',
				entityId: world.e.aldric,
				entityName: 'Aldric Vane',
				quote: 'He now serves the Ashen Ledger.'
			},
			{
				kind: 'entry_quote',
				entityId: world.e.watch,
				entityName: 'Harbour Watch',
				quote: WATCH_SENTENCE
			}
		]);
	});

	it('stores a source quote it cannot check as not checked, and holds a pipeline to its own sources', async () => {
		const unchecked = await call(gm(), 'propose_entry', {
			name: unique('Heard'),
			kind: 'character',
			body: 'A stranger.',
			summary: 'Met at the table.',
			evidence: [
				{
					type: 'source',
					source: 'Session 5 transcript',
					quote: 'The stranger gave no name at all.'
				}
			]
		});
		expect((await storedProposal(unchecked.proposalId)).evidence).toEqual([
			{
				kind: 'source_quote',
				source: 'Session 5 transcript',
				quote: 'The stranger gave no name at all.',
				verified: false
			}
		]);

		const pipeline = contextFor(world, 'owner', {
			origin: 'session',
			sources: [
				{
					id: 'transcript-5',
					title: 'Session 5 transcript',
					text: 'GM: A stranger enters.\nGM: The stranger gave no name at all, and left.'
				}
			]
		});
		const input = {
			name: unique('Heard'),
			kind: 'character',
			body: 'A stranger.',
			summary: 'Met at the table.'
		};
		const verified = await call(pipeline, 'propose_entry', {
			...input,
			evidence: [
				{ type: 'source', source: 'transcript-5', quote: 'The stranger  gave no name at all' }
			]
		});
		expect((await storedProposal(verified.proposalId)).evidence).toEqual([
			{
				kind: 'source_quote',
				source: 'transcript-5',
				quote: 'The stranger gave no name at all',
				verified: true
			}
		]);
		const invented = await refusal(pipeline, 'propose_entry', {
			...input,
			evidence: [
				{ type: 'source', source: 'transcript-5', quote: 'The stranger wore a golden mask.' }
			]
		});
		expect(invented.message).toContain('the quote is not in "transcript-5"');
		const unknown = await refusal(pipeline, 'propose_entry', {
			...input,
			evidence: [
				{ type: 'source', source: 'transcript-9', quote: 'The stranger gave no name at all' }
			]
		});
		expect(unknown.message).toContain('there is no source "transcript-9"');
	});
});

describe('guardrail 1: a call files a proposal and writes no canon', () => {
	const CANON_TABLES = ['entity', 'revision', 'claim'];

	/** Writes per table so far in this transaction, from Postgres's own counters; the difference
	 * is what a call wrote (the counters also hold the connection's earlier unflushed writes). */
	async function writeCounts(tx: Db): Promise<Map<string, number>> {
		const rows = await tx.execute<{ relname: string; writes: string }>(sql`
			select relname, (n_tup_ins + n_tup_upd + n_tup_del)::text as writes
			from pg_stat_xact_user_tables
		`);
		return new Map(rows.map((row) => [row.relname, Number(row.writes)]));
	}
	class Rollback extends Error {}

	it('touches proposal and proposal_plan and no table of canon, whoever calls', async () => {
		let written: string[] = [];
		await db
			.transaction(async (tx) => {
				const before = await writeCounts(tx as unknown as Db);
				for (const role of ['owner', 'viewer'] as const) {
					const ctx = contextFor(world, role, { db: tx as unknown as Db });
					await call(ctx, 'propose_entry', {
						name: unique('Wrote nothing'),
						kind: 'place',
						body: 'A place.',
						summary: 'New.',
						evidence: entryEvidence()
					});
					await call(ctx, 'propose_edit', {
						entry: world.e.aldric,
						changes: [{ type: 'append', text: 'An addition.' }],
						summary: 'Add.',
						evidence: entryEvidence()
					});
					await call(ctx, 'propose_claim', {
						subject: world.e.watch,
						predicate: 'employs',
						object: { kind: 'entry', entry: world.e.aldric },
						summary: 'Employs.',
						evidence: entryEvidence(WATCH_SENTENCE, world.e.watch)
					});
					await call(ctx, 'propose_claim', {
						subject: world.e.watch,
						predicate: 'statement',
						object: { kind: 'literal', value: 'keeps a ledger' },
						summary: 'A statement.',
						evidence: entryEvidence(WATCH_SENTENCE, world.e.watch)
					});
				}
				const after = await writeCounts(tx as unknown as Db);
				written = [...after]
					.filter(([table, writes]) => writes > (before.get(table) ?? 0))
					.map(([table]) => table)
					.sort();
				throw new Rollback();
			})
			.catch((e: unknown) => {
				if (!(e instanceof Rollback)) throw e;
			});
		expect(written).toEqual(['proposal', 'proposal_plan']);
		expect(written.filter((table) => CANON_TABLES.includes(table))).toEqual([]);
	});

	it('files each as one pending proposal, tool-triggered, with its plan already spent', async () => {
		const filed = await call(gm(), 'propose_edit', {
			entry: world.e.valdoria,
			changes: [
				{
					type: 'replace',
					find: 'a port city on the Sable Strait',
					replaceWith: 'a free port on the Sable Strait'
				}
			],
			summary: 'The city is free.',
			evidence: entryEvidence('Valdoria is a port city on the Sable Strait.', world.e.valdoria)
		});
		expect(filed).toMatchObject({ kind: 'update', status: 'pending', origin: 'mcp:Claude' });
		expect(filed.note).toMatch(/nothing in the world has changed/);
		const row = await storedProposal(filed.proposalId);
		expect(row).toMatchObject({
			kind: 'update',
			trigger: 'tool',
			outcome: 'pending',
			targetEntityId: world.e.valdoria,
			rationale: 'The city is free.',
			locale: 'en',
			credits: 0
		});
		expect(row.patch).toEqual({
			summary: 'The city is free.',
			before: 'Valdoria is a port city on the Sable Strait.',
			after: 'Valdoria is a free port on the Sable Strait.'
		});
		const [plan] = await db.execute<{ status: string; trigger: string }>(
			sql`select status::text, trigger::text from proposal_plan where id = ${row.planId}`
		);
		expect(plan).toEqual({ status: 'spent', trigger: 'tool' });
		// The entry itself is as it was.
		const [still] = await db
			.select({ body: entity.body })
			.from(entity)
			.where(eq(entity.id, world.e.valdoria));
		expect(still!.body).toBe('Valdoria is a port city on the Sable Strait.');
	});
});

describe('guardrail 2: the origin is stored on the proposal, whoever called', () => {
	const origins: ToolOrigin[] = [
		'loremaster',
		'import',
		'session',
		mcpOrigin('Claude'),
		mcpOrigin('  ChatGPT\n(Business)  ')
	];

	it.each(origins)('records %s', async (origin) => {
		const filed = await call(contextFor(world, 'owner', { origin }), 'propose_entry', {
			name: unique('Origin'),
			kind: 'item',
			body: 'An item.',
			summary: 'New.',
			evidence: entryEvidence()
		});
		expect(filed.origin).toBe(origin);
		expect((await storedProposal(filed.proposalId)).origin).toBe(origin);
	});

	it('refuses to file under an origin the database would refuse, rather than failing late', async () => {
		const err = await refusal(
			contextFor(world, 'owner', { origin: 'mcp:' as ToolOrigin }),
			'propose_entry',
			{ name: unique('Bad'), kind: 'item', body: 'x', summary: 'x', evidence: entryEvidence() }
		);
		expect(err.code).toBe('internal');
	});

	it('shows the origin to the GM in pending_proposals', async () => {
		const tools = toAiSdkTools(READ_TOOLS, contextFor(world, 'owner'));
		const out = (await (tools.pending_proposals!.execute as Executable)(
			{ limit: 200 },
			{ toolCallId: 't', messages: [] }
		)) as {
			proposals: Array<{ origin: string; trigger: string; evidence: Array<{ kind: string }> }>;
		};
		const fromTools = out.proposals.filter((p) => p.trigger === 'tool');
		expect(fromTools.length).toBeGreaterThan(0);
		expect(new Set(fromTools.map((p) => p.origin))).toContain('mcp:Claude');
		expect(fromTools.every((p) => p.evidence.every((e) => /_quote$/.test(e.kind)))).toBe(true);
		const old = out.proposals.find((p) => p.trigger === 'ask');
		expect(old?.origin).toBe('loremaster');
	});
});

describe('propose_entry', () => {
	it('refuses a name or an alias an entry already has, pointing at propose_edit', async () => {
		const input = { kind: 'character', body: 'x', summary: 'x', evidence: entryEvidence() };
		for (const name of ['Aldric Vane', 'aldric vane', 'Captain Vane']) {
			const err = await refusal(gm(), 'propose_entry', { ...input, name });
			expect(err.code, name).toBe('invalid_input');
			expect(err.message, name).toContain('propose_edit');
		}
		const alias = await refusal(gm(), 'propose_entry', {
			...input,
			name: unique('Newcomer'),
			aliases: ['Harbour Watch']
		});
		expect(alias.message).toContain('one of the aliases');
	});

	it('refuses a kind the world does not have, listing the ones it does', async () => {
		const err = await refusal(gm(), 'propose_entry', {
			name: unique('Odd'),
			kind: 'dragon',
			body: 'x',
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(err.message).toContain('Unknown kind "dragon"');
		expect(err.message).toContain('tavern');
	});

	it('files a draft entry that the accept turns into an entry, tracked as AI-accepted', async () => {
		const name = unique('Sable Winter');
		const filed = await call(gm(), 'propose_entry', {
			name,
			kind: 'event',
			aliases: ['The Long Cold'],
			body: 'The winter after which [[Aldric Vane]] was dismissed.',
			summary: 'Aldric’s entry names it.',
			evidence: entryEvidence()
		});
		expect(filed).toMatchObject({ kind: 'draft_entity', entry: { name, kind: 'event' } });
		expect('slug' in filed).toBe(false);
		const [before] = await db.select().from(entity).where(eq(entity.name, name));
		expect(before).toBeUndefined();

		const accepted = await acceptProposal(db, { proposalId: filed.proposalId });
		expect(accepted.outcome).toBe('accepted');
		const [created] = await db.select().from(entity).where(eq(entity.name, name));
		expect(created).toMatchObject({
			universeId: world.universeId,
			aliases: [{ text: 'The Long Cold', language: null }],
			body: 'The winter after which [[Aldric Vane]] was dismissed.'
		});
		const [rev] = await db.select().from(revision).where(eq(revision.entityId, created!.id));
		expect(rev).toMatchObject({ authorKind: 'ai_accepted', proposalId: filed.proposalId });
	});
});

describe('propose_edit', () => {
	it('applies exact replacements and appended text to the stored body, secret blocks kept', async () => {
		const filed = await call(gm(), 'propose_edit', {
			entry: world.e.aldric,
			changes: [
				{ type: 'append', text: 'He keeps a ledger of debts.' },
				{
					type: 'replace',
					find: 'dismissed from the Harbour Watch',
					replaceWith: 'dismissed from the [[Harbour Watch]]'
				}
			],
			summary: 'Link the Watch and add the ledger.',
			evidence: entryEvidence()
		});
		const row = await storedProposal(filed.proposalId);
		const patch = row.patch as { before: string; after: string };
		expect(patch.after).toContain('dismissed from the [[Harbour Watch]] after the Sable Winter.');
		expect(patch.after).toContain(SECRET_SENTENCE);
		expect(patch.after.endsWith('\n\nHe keeps a ledger of debts.')).toBe(true);
		const [stored] = await db
			.select({ body: entity.body })
			.from(entity)
			.where(eq(entity.id, world.e.aldric));
		expect(patch.before).toBe(stored!.body);
	});

	it('refuses a passage that is missing, ambiguous, overlapping, or a change that changes nothing', async () => {
		const base = { entry: world.e.aldric, summary: 'x', evidence: entryEvidence() };
		const missing = await refusal(gm(), 'propose_edit', {
			...base,
			changes: [{ type: 'replace', find: 'never written', replaceWith: 'x' }]
		});
		expect(missing.message).toContain('is not in "Aldric Vane"');
		const ambiguous = await refusal(gm(), 'propose_edit', {
			...base,
			changes: [{ type: 'replace', find: 'Aldric', replaceWith: 'x' }]
		});
		expect(ambiguous.message).toMatch(/appears 2 times/);
		const overlapping = await refusal(gm(), 'propose_edit', {
			...base,
			changes: [
				{ type: 'replace', find: 'dismissed from the Harbour', replaceWith: 'x' },
				{ type: 'replace', find: 'Harbour Watch after', replaceWith: 'y' }
			]
		});
		expect(overlapping.message).toContain('overlapping');
		const nothing = await refusal(gm(), 'propose_edit', {
			...base,
			changes: [{ type: 'replace', find: 'He now serves', replaceWith: 'He now serves' }]
		});
		expect(nothing.message).toContain('exactly as it is');
	});

	it('is accepted into an update that keeps what the GM wrote', async () => {
		const filed = await call(gm(), 'propose_edit', {
			entry: world.e.watch,
			changes: [{ type: 'append', text: 'It answers to the harbourmaster.' }],
			summary: 'Who it answers to.',
			evidence: entryEvidence(WATCH_SENTENCE, world.e.watch)
		});
		await acceptProposal(db, { proposalId: filed.proposalId });
		const [now] = await db
			.select({ body: entity.body })
			.from(entity)
			.where(eq(entity.id, world.e.watch));
		expect(now!.body).toBe(`${WATCH_SENTENCE}\n\nIt answers to the harbourmaster.`);
		const [rev] = await db.select().from(revision).where(eq(revision.proposalId, filed.proposalId));
		expect(rev?.authorKind).toBe('ai_accepted');
	});
});

describe('propose_claim', () => {
	const evidence = () => entryEvidence(WATCH_SENTENCE, world.e.watch);

	async function numberPredicate(): Promise<string> {
		const key = unique('age');
		await db.insert(relationType).values({
			universeId: world.universeId,
			key,
			label: key,
			inverseLabel: 'age of',
			cardinality: 'many_to_one',
			objectKind: 'literal',
			valueType: 'number',
			allowedFrom: ['character'],
			allowedTo: []
		});
		return key;
	}

	it('files a relation proposal between two entries that the accept writes as a claim', async () => {
		const filed = await call(gm(), 'propose_claim', {
			subject: world.e.watch,
			predicate: 'employs',
			object: { kind: 'entry', entry: world.e.aldric },
			summary: 'The Watch employs Aldric.',
			evidence: evidence()
		});
		expect(filed).toMatchObject({
			kind: 'relation',
			origin: 'mcp:Claude',
			claim: { predicate: 'employs', object: { kind: 'entry' } }
		});
		const row = await storedProposal(filed.proposalId);
		expect(row).toMatchObject({
			kind: 'relation',
			targetEntityId: world.e.watch,
			relatedEntityId: world.e.aldric,
			trigger: 'tool'
		});
		expect(await db.select().from(claim).where(eq(claim.proposalId, filed.proposalId))).toEqual([]);

		await acceptProposal(db, { proposalId: filed.proposalId });
		const [written] = await db.select().from(claim).where(eq(claim.proposalId, filed.proposalId));
		expect(written).toMatchObject({
			subjectEntityId: world.e.watch,
			objectEntityId: world.e.aldric,
			sourceKind: 'proposal',
			authorKind: 'ai_accepted',
			validFrom: null,
			validTo: null
		});
	});

	it('files a value claim with its interval that the accept writes as one claim', async () => {
		const sessions = await sessionsForUniverse(db, world.universeId);
		expect(sessions.length).toBeGreaterThanOrEqual(2);
		const [first, second] = sessions as [(typeof sessions)[number], (typeof sessions)[number]];
		const filed = await call(gm(), 'propose_claim', {
			subject: world.e.watch,
			predicate: 'statement',
			object: { kind: 'literal', value: 'has a new harbourmaster', lang: 'en' },
			validFrom: first.ordinal,
			validTo: second.ordinal,
			validLabel: 'the second winter',
			summary: 'A statement.',
			evidence: evidence()
		});
		expect(filed.kind).toBe('value_claim');
		expect((await storedProposal(filed.proposalId)).patch).toEqual({
			value: 'has a new harbourmaster',
			lang: 'en',
			validFrom: first.ordinal,
			validTo: second.ordinal,
			validLabel: 'the second winter'
		});
		await acceptProposal(db, { proposalId: filed.proposalId });
		const [written] = await db.select().from(claim).where(eq(claim.proposalId, filed.proposalId));
		expect(written).toMatchObject({
			subjectEntityId: world.e.watch,
			objectEntityId: null,
			objectLiteral: { value: 'has a new harbourmaster', lang: 'en' },
			sourceKind: 'proposal',
			authorKind: 'ai_accepted',
			validFrom: first.ordinal,
			validTo: second.ordinal,
			validLabel: 'the second winter'
		});
	});

	it('refuses a claim that does not fit its predicate, saying which rule', async () => {
		const age = await numberPredicate();
		const base = { summary: 'x', evidence: evidence() };
		const cases: Array<[Record<string, unknown>, string]> = [
			[
				{
					subject: world.e.valdoria,
					predicate: 'member_of',
					object: { kind: 'entry', entry: world.e.watch }
				},
				'"member_of" starts from character, and "Valdoria" is a place'
			],
			[
				{
					subject: world.e.aldric,
					predicate: 'member_of',
					object: { kind: 'entry', entry: world.e.valdoria }
				},
				'"member_of" points at faction, and "Valdoria" is a place'
			],
			[
				{
					subject: world.e.aldric,
					predicate: 'member_of',
					object: { kind: 'entry', entry: world.e.aldric }
				},
				'A claim cannot connect an entry to itself'
			],
			[
				{ subject: world.e.aldric, predicate: age, object: { kind: 'literal', value: 'forty' } },
				`"${age}" takes a number value`
			],
			[
				{ subject: world.e.valdoria, predicate: age, object: { kind: 'literal', value: 40 } },
				`"${age}" starts from character`
			],
			[
				{
					subject: world.e.aldric,
					predicate: 'statement',
					object: { kind: 'entry', entry: world.e.watch }
				},
				'"statement" takes a value'
			],
			[
				{
					subject: world.e.aldric,
					predicate: 'member_of',
					object: { kind: 'literal', value: 'x' }
				},
				'"member_of" connects two entries'
			],
			[
				{
					subject: world.e.aldric,
					predicate: 'no_such_predicate',
					object: { kind: 'literal', value: 'x' }
				},
				'Unknown predicate "no_such_predicate"'
			]
		];
		for (const [input, reason] of cases) {
			const err = await refusal(gm(), 'propose_claim', { ...base, ...input });
			expect(err.code, reason).toBe('invalid_input');
			expect(err.message, reason).toContain(reason);
		}
		const ok = await call(gm(), 'propose_claim', {
			...base,
			subject: world.e.aldric,
			predicate: age,
			object: { kind: 'literal', value: 40 }
		});
		expect(ok.kind).toBe('value_claim');
	});

	it('refuses an interval that is backwards or names a session the world does not have', async () => {
		const base = {
			subject: world.e.watch,
			predicate: 'statement',
			object: { kind: 'literal', value: 'dated' },
			summary: 'x',
			evidence: evidence()
		};
		const backwards = await refusal(gm(), 'propose_claim', { ...base, validFrom: 2, validTo: 1 });
		expect(backwards.message).toContain('after validTo');
		const missing = await refusal(gm(), 'propose_claim', { ...base, validFrom: 40 });
		expect(missing.message).toContain('No session has the number 40');
		expect(missing.message).toMatch(/numbered 1, 2/);
		const zero = await refusal(gm(), 'propose_claim', { ...base, validFrom: 0 });
		expect(zero.code).toBe('invalid_input');
	});

	it('tells the GM’s assistant when the world already says it', async () => {
		const err = await refusal(gm(), 'propose_claim', {
			subject: world.e.aldric,
			predicate: 'member_of',
			object: { kind: 'entry', entry: world.e.watch },
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(err.message).toContain(`claim ${world.c.member}`);
	});
});

describe('a caller who is not the GM proposes only against what it can read', () => {
	it('answers a hidden entry exactly as a missing one, as subject, as edit target and as evidence', async () => {
		const forms: Array<[string, (entry: string) => Record<string, unknown>]> = [
			[
				'propose_claim',
				(entry) => ({
					subject: entry,
					predicate: 'statement',
					object: { kind: 'literal', value: 'x' },
					summary: 'x',
					evidence: entryEvidence()
				})
			],
			[
				'propose_edit',
				(entry) => ({
					entry,
					changes: [{ type: 'append', text: 'x' }],
					summary: 'x',
					evidence: entryEvidence()
				})
			],
			[
				'propose_entry',
				(entry) => ({
					name: unique('Probe'),
					kind: 'place',
					body: 'x',
					summary: 'x',
					evidence: [{ type: 'entry', entry, quote: 'The hidden vault holds the Concord crown.' }]
				})
			]
		];
		for (const [name, build] of forms) {
			const hidden = await refusal(table(), name, build(world.e.vault));
			const absent = await refusal(table(), name, build('a-slug-that-is-nowhere'));
			expect(hidden.code, name).toBe(absent.code);
			expect(hidden.message.replace(world.e.vault, 'REF'), name).toBe(
				absent.message.replace('a-slug-that-is-nowhere', 'REF')
			);
			expect(hidden.message, name).not.toContain('Hidden Vault');
		}
	});

	it('refuses by name an entry the table has not discovered, which it can already see exists', async () => {
		const err = await refusal(table(), 'propose_edit', {
			entry: world.e.cairn,
			changes: [{ type: 'append', text: 'x' }],
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(err.code).toBe('forbidden');
		expect(err.message).toContain('has not been revealed to the table');
		const claimErr = await refusal(table(), 'propose_claim', {
			subject: world.e.aldric,
			predicate: 'located_in',
			object: { kind: 'entry', entry: world.e.cairn },
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(claimErr.code).toBe('forbidden');
		const cite = await refusal(table(), 'propose_entry', {
			name: unique('Cite'),
			kind: 'place',
			body: 'x',
			summary: 'x',
			evidence: [
				{
					type: 'entry',
					entry: world.e.cairn,
					quote: 'Cairnmouth is a fishing village north of the strait.'
				}
			]
		});
		expect(cite.message).toContain('cannot be cited');
	});

	it('cannot quote, target or learn of a secret block, and the GM can', async () => {
		const viaQuote = await refusal(table(), 'propose_entry', {
			name: unique('Secret'),
			kind: 'faction',
			body: 'x',
			summary: 'x',
			evidence: entryEvidence(SECRET_SENTENCE)
		});
		expect(viaQuote.message).toContain('the quote is not in "Aldric Vane"');
		const viaEdit = await refusal(table(), 'propose_edit', {
			entry: world.e.aldric,
			changes: [{ type: 'replace', find: 'secretly the heir', replaceWith: 'x' }],
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(viaEdit.message).toContain('must appear exactly once in what you can read');
		const nowhere = await refusal(table(), 'propose_edit', {
			entry: world.e.aldric,
			changes: [{ type: 'replace', find: 'a sentence nobody wrote', replaceWith: 'x' }],
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(nowhere.message).toBe(viaEdit.message);

		const asGm = await call(gm(), 'propose_entry', {
			name: unique('Secret'),
			kind: 'faction',
			body: 'The Drowned Concord.',
			summary: 'From the GM’s own secret.',
			evidence: entryEvidence(SECRET_SENTENCE)
		});
		expect(asGm.status).toBe('pending');
	});

	it('edits what it can read and leaves the secret in the body it diffs against', async () => {
		const filed = await call(table(), 'propose_edit', {
			entry: world.e.aldric,
			changes: [
				{ type: 'replace', find: 'after the Sable Winter', replaceWith: 'after the last winter' }
			],
			summary: 'Say when.',
			evidence: entryEvidence()
		});
		expect(filed.origin).toBe('mcp:ChatGPT');
		const patch = (await storedProposal(filed.proposalId)).patch as { after: string };
		expect(patch.after).toContain('after the last winter');
		expect(patch.after).toContain(SECRET_SENTENCE);
		expect(JSON.stringify(filed)).not.toContain('Drowned Concord');
	});

	it('does not clash with a hidden entry, says nothing of its slug, and does with one it can see', async () => {
		const free = await call(table(), 'propose_entry', {
			name: 'The Hidden Vault',
			kind: 'place',
			body: 'A vault of its own.',
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(free.status).toBe('pending');
		expect(JSON.stringify(free)).not.toMatch(/slug|hidden-vault/);
		const visible = await refusal(table(), 'propose_entry', {
			name: 'Valdoria',
			kind: 'place',
			body: 'x',
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(visible.message).toContain('propose_edit');
		// The table cannot see a hidden alias of an undiscovered entry, so it cannot clash with one.
		const alias = await call(table(), 'propose_entry', {
			name: unique('Rat'),
			kind: 'place',
			aliases: ['The 100% Rat'],
			body: 'x',
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(alias.status).toBe('pending');
	});

	it('proposes a claim between entries it can read, and is not told when the world already says it', async () => {
		const filed = await call(table(), 'propose_claim', {
			subject: world.e.aldric,
			predicate: 'member_of',
			object: { kind: 'entry', entry: world.e.watch },
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(filed).toMatchObject({ kind: 'relation', origin: 'mcp:ChatGPT' });
	});

	it('does not offer a predicate it cannot see, and cannot date a claim', async () => {
		const key = unique('secretpred');
		await db.insert(relationType).values({
			universeId: world.universeId,
			key,
			label: key,
			inverseLabel: key,
			cardinality: 'many_to_many',
			allowedFrom: ['character'],
			allowedTo: ['faction']
		});
		const err = await refusal(table(), 'propose_claim', {
			subject: world.e.aldric,
			predicate: key,
			object: { kind: 'entry', entry: world.e.watch },
			summary: 'x',
			evidence: entryEvidence()
		});
		expect(err.message).toContain(`Unknown predicate "${key}"`);
		expect(err.message.split('Valid predicate keys:')[1]).not.toContain(key);

		const dated = await refusal(table(), 'propose_claim', {
			subject: world.e.watch,
			predicate: 'statement',
			object: { kind: 'literal', value: 'x' },
			validFrom: 1,
			summary: 'x',
			evidence: entryEvidence(WATCH_SENTENCE, world.e.watch)
		});
		expect(dated.code).toBe('forbidden');
	});
});

describe('through the AI SDK end to end', () => {
	function usage() {
		return {
			inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
			outputTokens: { total: 5, text: 5, reasoning: undefined }
		};
	}

	it('lets a model propose, reads its refusal when it has no evidence, and tries again', async () => {
		let step = 0;
		const prompts: string[] = [];
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test',
			doGenerate: async (options) => {
				step += 1;
				prompts.push(JSON.stringify(options.prompt));
				const input =
					step === 1
						? { name: unique('Model'), kind: 'place', body: 'A place.', summary: 'New.' }
						: {
								name: unique('Model'),
								kind: 'place',
								body: 'A place.',
								summary: 'New.',
								evidence: entryEvidence()
							};
				if (step <= 2) {
					return {
						content: [
							{
								type: 'tool-call',
								toolCallId: `c${step}`,
								toolName: 'propose_entry',
								input: JSON.stringify(input)
							}
						],
						finishReason: { unified: 'tool-calls', raw: undefined },
						usage: usage(),
						warnings: []
					};
				}
				return {
					content: [{ type: 'text', text: 'filed' }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: usage(),
					warnings: []
				};
			}
		});
		const result = await generateText({
			model: model as never,
			prompt: 'Propose a place.',
			tools: toAiSdkTools(
				PROPOSE_TOOLS,
				contextFor(world, 'owner', { origin: mcpOrigin('Claude') })
			),
			stopWhen: stepCountIs(4)
		});
		expect(result.text).toBe('filed');
		// The first call never reached the tool: the schema refused it, and the model could read why.
		expect(prompts[1]).toMatch(/evidence/);
		const out = result.steps[1]?.toolResults[0]?.output as { origin: string; status: string };
		expect(out).toMatchObject({ origin: 'mcp:Claude', status: 'pending' });
	});
});

/** An entry of the test world the players have discovered, with the body given. */
async function revealedEntry(name: string, body: string): Promise<string> {
	const [row] = await db
		.insert(entity)
		.values({
			universeId: world.universeId,
			slug: unique('rev'),
			name,
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			body
		})
		.returning({ id: entity.id });
	await db.insert(revelation).values({
		universeId: world.universeId,
		kind: 'entity',
		entityId: row!.id,
		confirmedAt: new Date(),
		note: ''
	});
	return row!.id;
}

describe('propose_edit cannot be used to count or reach what is hidden (guardrail 6)', () => {
	it('answers a passage that is also in a secret exactly as one that is not, and replaces the visible one', async () => {
		// "Aldric Vane" is once in the text the table reads and once in a secret block.
		const filed = await call(table(), 'propose_edit', {
			entry: world.e.aldric,
			changes: [{ type: 'replace', find: 'Aldric Vane', replaceWith: 'Captain Aldric' }],
			summary: 'x',
			evidence: entryEvidence()
		});
		const patch = (await storedProposal(filed.proposalId)).patch as { after: string };
		expect(patch.after).toContain('Captain Aldric was dismissed from the Harbour Watch');
		expect(patch.after).toContain(SECRET_SENTENCE);
		expect(patch.after.split('Captain Aldric')).toHaveLength(2);
	});

	it('never matches text that is only in a secret, or only across the join where a block was removed', async () => {
		// Stripped for the table this reads "Alpha ends.\n\nBeta begins."; the secret holds the same words.
		const id = await revealedEntry(
			unique('Junction'),
			'Alpha ends.\n\n:::secret\nAlpha ends.\n\nBeta begins. Hidden words.\n:::\n\nBeta begins.'
		);
		const edit = (find: string) =>
			refusal(table(), 'propose_edit', {
				entry: id,
				changes: [{ type: 'replace', find, replaceWith: 'X' }],
				summary: 'x',
				evidence: entryEvidence()
			});
		const junction = await edit('Alpha ends.\n\nBeta begins.');
		const secretOnly = await edit('Hidden words.');
		const nowhere = await edit('Zebra Quux words.');
		expect(junction.message).toBe(secretOnly.message);
		expect(secretOnly.message).toBe(nowhere.message.replace('Zebra Quux words.', ''));
		// What is outside the block is still editable, and only that copy is replaced.
		const ok = await call(table(), 'propose_edit', {
			entry: id,
			changes: [{ type: 'replace', find: 'Beta begins.', replaceWith: 'Gamma begins.' }],
			summary: 'x',
			evidence: entryEvidence()
		});
		const after = ((await storedProposal(ok.proposalId)).patch as { after: string }).after;
		expect(after).toContain('Beta begins. Hidden words.');
		expect(after.endsWith('Gamma begins.')).toBe(true);
	});

	it('cannot append into a secret block that was never closed, and the GM can', async () => {
		const id = await revealedEntry(unique('Open'), 'Public line.\n\n:::secret\nStill hidden.');
		const body = {
			entry: id,
			changes: [{ type: 'append', text: 'A new public sentence.' }],
			summary: 'x',
			evidence: entryEvidence()
		};
		expect((await refusal(table(), 'propose_edit', body)).code).toBe('invalid_input');
		expect((await call(gm(), 'propose_edit', body)).status).toBe('pending');
	});
});

describe('evidence floor', () => {
	it('counts a quote without its [[mention]] brackets', async () => {
		const err = await refusal(gm(), 'propose_entry', {
			name: unique('Floor'),
			kind: 'item',
			body: 'x',
			summary: 'x',
			evidence: [{ type: 'entry', entry: world.e.aldric, quote: '[[Ald]][[ric]]' }]
		});
		expect(err.message).toContain('too short to be a sentence');
	});
});

describe('duplicates', () => {
	const entryInput = (name: string, body = 'A place.') => ({
		name,
		kind: 'place',
		body,
		summary: 'New.',
		evidence: entryEvidence()
	});

	it('lands a retry of a pending entry on the proposal that is waiting, and refuses a different one under the same name', async () => {
		const name = unique('Twice');
		const first = await call(gm(), 'propose_entry', entryInput(name));
		const retry = await call(gm(), 'propose_entry', entryInput(name.toUpperCase()));
		expect(retry.proposalId).toBe(first.proposalId);
		expect(String(retry.note)).toContain('already waiting');
		const other = await refusal(gm(), 'propose_entry', entryInput(name, 'A different place.'));
		expect(other.message).toContain('already waiting for the GM');
		const rows = await db.select().from(proposal).where(eq(proposal.universeId, world.universeId));
		expect(rows.filter((r) => (r.patch as { name?: string }).name === name)).toHaveLength(1);
	});

	it('gives two pending drafts of one name from different callers two slugs, so the second accept cannot fold onto the first', async () => {
		const name = unique('Same Name');
		const a = await call(gm(), 'propose_entry', entryInput(name));
		const b = await call(
			contextFor(world, 'owner', { origin: mcpOrigin('ChatGPT') }),
			'propose_entry',
			entryInput(name)
		);
		expect(b.proposalId).not.toBe(a.proposalId);
		const slugs = [a.proposalId, b.proposalId];
		const patches = await Promise.all(
			slugs.map(async (id) => (await storedProposal(id)).patch as { slug: string })
		);
		expect(new Set(patches.map((p) => p.slug)).size).toBe(2);
		await acceptProposal(db, { proposalId: a.proposalId });
		await acceptProposal(db, { proposalId: b.proposalId });
		const made = await db
			.select({ name: entity.name, body: entity.body })
			.from(entity)
			.where(eq(entity.name, name));
		expect(made).toHaveLength(2);
	});

	it('lands a retry of a pending claim on it, and answers a second accept of the same claim with a handled refusal', async () => {
		const claimInput = {
			subject: world.e.valdoria,
			predicate: 'statement',
			object: { kind: 'literal', value: unique('a statement made twice') },
			summary: 'x',
			evidence: entryEvidence('Valdoria is a port city on the Sable Strait.', world.e.valdoria)
		};
		const first = await call(gm(), 'propose_claim', claimInput);
		const retry = await call(gm(), 'propose_claim', claimInput);
		expect(retry.proposalId).toBe(first.proposalId);
		// Two callers file the same claim: both are pending, and only one can be accepted.
		const second = await call(
			contextFor(world, 'owner', { origin: mcpOrigin('ChatGPT') }),
			'propose_claim',
			claimInput
		);
		expect(second.proposalId).not.toBe(first.proposalId);
		await acceptProposal(db, { proposalId: first.proposalId });
		const err = await acceptProposal(db, { proposalId: second.proposalId }).catch((e) => e);
		expect(err).toBeInstanceOf(ProposalClaimRefusedError);
		expect((err as ProposalClaimRefusedError).violations).toEqual(['alreadyStated']);
		expect((await storedProposal(second.proposalId)).outcome).toBe('pending');
	});
});

describe('a stale edit is refused at accept, and nothing else changes', () => {
	it('refuses an update a tool wrote against a body the entry no longer has, and still accepts one that is current', async () => {
		const id = await revealedEntry(unique('Stale'), 'The first version.');
		const stale = await call(gm(), 'propose_edit', {
			entry: id,
			changes: [{ type: 'append', text: 'Added by an assistant.' }],
			summary: 'x',
			evidence: entryEvidence()
		});
		await db
			.update(entity)
			.set({ body: 'The first version, then the GM edited it.' })
			.where(eq(entity.id, id));
		const err = await acceptProposal(db, { proposalId: stale.proposalId }).catch((e) => e);
		expect(err).toBeInstanceOf(ProposalStaleError);
		const [kept] = await db.select({ body: entity.body }).from(entity).where(eq(entity.id, id));
		expect(kept!.body).toBe('The first version, then the GM edited it.');
		expect((await storedProposal(stale.proposalId)).outcome).toBe('pending');

		const current = await call(gm(), 'propose_edit', {
			entry: id,
			changes: [{ type: 'append', text: 'Added again.' }],
			summary: 'x',
			evidence: entryEvidence()
		});
		await acceptProposal(db, { proposalId: current.proposalId });
		const [now] = await db.select({ body: entity.body }).from(entity).where(eq(entity.id, id));
		expect(now!.body).toBe('The first version, then the GM edited it.\n\nAdded again.');
	});

	it('leaves an update from any other writer as it was: applied over whatever the body is now', async () => {
		const id = await revealedEntry(unique('Ask'), 'Before.');
		const [row] = await db
			.insert(proposal)
			.values({
				universeId: world.universeId,
				trigger: 'ask',
				kind: 'update',
				targetEntityId: id,
				patch: { summary: 's', before: 'Before.', after: 'After.' }
			})
			.returning({ id: proposal.id });
		await db.update(entity).set({ body: 'Edited meanwhile.' }).where(eq(entity.id, id));
		await acceptProposal(db, { proposalId: row!.id });
		const [now] = await db.select({ body: entity.body }).from(entity).where(eq(entity.id, id));
		expect(now!.body).toBe('After.');
	});
});
