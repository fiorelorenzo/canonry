import { stepCountIs, generateText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { closeDb, sql, type Db } from '@canonry/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import { ALL_TOOLS, READ_TOOLS, toolsForScopes } from './registry.js';
import { ToolError, defineTool, invokeTool } from './tool.js';
import { openTestDb } from './test-db.js';
import { contextFor, seedWorld, type World } from './test-fixtures.js';

let db: Db;
let world: World;

beforeAll(async () => {
	db = openTestDb();
	world = await seedWorld(db);
});

afterAll(async () => {
	await closeDb(db);
});

const EXPECTED = [
	'search_canon',
	'get_entry',
	'list_entries',
	'entity_claims',
	'neighbours',
	'world_at_session',
	'open_flags',
	'pending_proposals',
	'waiting_decisions',
	'unwritten_names',
	'recent_changes',
	'players_know',
	'thin_entries'
];

describe('the read tools as a registry', () => {
	it('names the read tools, each once', () => {
		expect(READ_TOOLS.map((t) => t.name)).toEqual(EXPECTED);
	});

	it('declares every tool read-only, idempotent, closed-world and under canon:read', () => {
		for (const definition of READ_TOOLS) {
			expect(definition.annotations, definition.name).toEqual({
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false
			});
			expect(definition.scope, definition.name).toBe('canon:read');
			expect(definition.description.length, definition.name).toBeGreaterThan(80);
			expect(definition.title.length, definition.name).toBeGreaterThan(0);
		}
	});

	it('offers a tool only to a caller holding its scope', () => {
		expect(toolsForScopes(READ_TOOLS, [])).toEqual([]);
		expect(toolsForScopes(READ_TOOLS, ['canon:propose', 'session:submit'])).toEqual([]);
		expect(toolsForScopes(READ_TOOLS, ['canon:read'])).toHaveLength(EXPECTED.length);
	});

	it('has schemas a model-facing transport can describe', () => {
		for (const definition of READ_TOOLS) {
			const input = z.toJSONSchema(definition.inputSchema, { io: 'input' });
			expect(input.type, definition.name).toBe('object');
			expect(() => z.toJSONSchema(definition.outputSchema, { io: 'output' })).not.toThrow();
		}
	});

	it('refuses a definition that contradicts itself', () => {
		const base = {
			title: 'x',
			description: 'x',
			inputSchema: z.object({}),
			outputSchema: z.object({}),
			scope: 'canon:read' as const,
			run: async () => ({})
		};
		const annotations = {
			readOnlyHint: true,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false
		};
		expect(() => defineTool({ ...base, name: 'Not-Snake', annotations })).toThrow(/snake case/);
		expect(() =>
			defineTool({
				...base,
				name: 'ok_name',
				annotations: { ...annotations, destructiveHint: true }
			})
		).toThrow(/read-only and destructive/);
	});
});

describe('invokeTool', () => {
	it('fails loudly when a tool returns what its output schema does not describe', async () => {
		const broken = defineTool({
			name: 'broken',
			title: 'broken',
			description: 'returns the wrong thing',
			inputSchema: z.object({}),
			outputSchema: z.object({ n: z.number() }),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false
			},
			scope: 'canon:read',
			run: async () => ({ n: 'not a number' }) as unknown as { n: number }
		});
		const err = await invokeTool(broken, contextFor(world, 'owner'), {}).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ToolError);
		expect((err as ToolError).code).toBe('internal');
	});

	it('drops a field the output schema does not name, so nothing leaves by accident', async () => {
		const leaky = defineTool({
			name: 'leaky',
			title: 'leaky',
			description: 'returns more than it says',
			inputSchema: z.object({}),
			outputSchema: z.object({ ok: z.boolean() }),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false
			},
			scope: 'canon:read',
			run: async () => ({ ok: true, secret: 'gm only' })
		});
		expect(await invokeTool(leaky, contextFor(world, 'owner'), {})).toEqual({ ok: true });
	});
});

/** Rows written per table so far, from Postgres's own counters for this session. The counters
 * keep what earlier transactions of the same connection have not yet flushed (the seed's own
 * inserts), so a caller takes one before and one after and compares. */
async function writeCounts(tx: Db): Promise<Map<string, number>> {
	const rows = await tx.execute<{ relname: string; writes: string }>(sql`
		select relname, (n_tup_ins + n_tup_upd + n_tup_del)::text as writes
		from pg_stat_xact_user_tables
	`);
	return new Map(rows.map((row) => [row.relname, Number(row.writes)]));
}

function writtenSince(before: Map<string, number>, after: Map<string, number>): string[] {
	return [...after]
		.filter(([table, writes]) => writes > (before.get(table) ?? 0))
		.map(([table]) => table);
}

class Rollback extends Error {}

describe('read tools never write (guardrail 1)', () => {
	const CALLS: Array<[string, Record<string, unknown>]> = [
		['search_canon', { query: 'Aldric Vane dismissed Harbour Watch' }],
		['get_entry', { entry: 'aldric' }],
		['list_entries', {}],
		['entity_claims', { entry: 'aldric' }],
		['neighbours', { entry: 'aldric', hops: 3 }],
		['world_at_session', { session: 'session3' }],
		['open_flags', {}],
		['pending_proposals', {}]
	];

	it('notices a write, so the check below means something', async () => {
		let seen: string[] = [];
		await db
			.transaction(async (tx) => {
				const before = await writeCounts(tx as unknown as Db);
				await tx.execute(sql`update entity set name = name where id = ${world.e.aldric}`);
				seen = writtenSince(before, await writeCounts(tx as unknown as Db));
				throw new Rollback();
			})
			.catch((e: unknown) => {
				if (!(e instanceof Rollback)) throw e;
			});
		expect(seen).toEqual(['entity']);
	});

	it('runs every tool, as the GM and as a viewer, without one insert, update or delete', async () => {
		let seen: string[] | undefined;
		await db
			.transaction(async (tx) => {
				const before = await writeCounts(tx as unknown as Db);
				for (const role of ['owner', 'viewer'] as const) {
					const ctx = contextFor(world, role, { db: tx as unknown as Db });
					const tools = toAiSdkTools(READ_TOOLS, ctx);
					for (const [name, rawInput] of CALLS) {
						const input = { ...rawInput };
						// Resolve the short names above to this world's ids.
						for (const key of ['entry', 'session'] as const) {
							if (input[key] === 'aldric') input[key] = world.e.aldric;
							if (input[key] === 'session3') input[key] = world.e.session3;
						}
						await (tools[name]!.execute as (i: unknown, o: unknown) => Promise<unknown>)(input, {
							toolCallId: 't',
							messages: []
						}).catch((e: unknown) => {
							// A viewer is refused the queue, and cannot name an undiscovered session.
							if (!(e instanceof ToolError)) throw e;
						});
					}
				}
				seen = writtenSince(before, await writeCounts(tx as unknown as Db));
				throw new Rollback();
			})
			.catch((e: unknown) => {
				if (!(e instanceof Rollback)) throw e;
			});
		expect(seen).toEqual([]);
	});
});

describe('through the AI SDK end to end', () => {
	function usage() {
		return {
			inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
			outputTokens: { total: 5, text: 5, reasoning: undefined }
		};
	}

	it('lets a model call a tool and read its schema-checked result', async () => {
		let step = 0;
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test',
			doGenerate: async () => {
				step += 1;
				if (step === 1) {
					return {
						content: [
							{
								type: 'tool-call',
								toolCallId: 'c1',
								toolName: 'entity_claims',
								input: JSON.stringify({ entry: world.e.aldric, predicate: 'member_of' })
							}
						],
						finishReason: { unified: 'tool-calls', raw: undefined },
						usage: usage(),
						warnings: []
					};
				}
				return {
					content: [{ type: 'text', text: 'done' }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: usage(),
					warnings: []
				};
			}
		});
		const result = await generateText({
			model: model as never,
			prompt: 'Who is Aldric a member of?',
			tools: toAiSdkTools(READ_TOOLS, contextFor(world, 'owner')),
			stopWhen: stepCountIs(3)
		});
		const toolResult = result.steps[0]?.toolResults[0];
		expect(toolResult?.toolName).toBe('entity_claims');
		expect((toolResult?.output as { claims: Array<{ id: string }> }).claims[0]?.id).toBe(
			world.c.member
		);
		expect(result.text).toBe('done');
	});

	it('hands the model a refusal it can read instead of throwing the run away', async () => {
		let step = 0;
		let secondPrompt = '';
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test',
			doGenerate: async (options) => {
				step += 1;
				if (step === 1) {
					return {
						content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'open_flags', input: '{}' }],
						finishReason: { unified: 'tool-calls', raw: undefined },
						usage: usage(),
						warnings: []
					};
				}
				secondPrompt = JSON.stringify(options.prompt);
				return {
					content: [{ type: 'text', text: 'not allowed' }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: usage(),
					warnings: []
				};
			}
		});
		const result = await generateText({
			model: model as never,
			prompt: 'Any open flags?',
			tools: toAiSdkTools(READ_TOOLS, contextFor(world, 'viewer')),
			stopWhen: stepCountIs(3)
		});
		expect(result.text).toBe('not allowed');
		expect(secondPrompt).toContain('only available to the GM');
	});
});

describe('what no tool can do', () => {
	it('gives players nothing: a secret leaves its block on the GM’s own press alone', () => {
		expect(ALL_TOOLS.filter((tool) => /reveal|secret/i.test(tool.name))).toEqual([]);
		expect(new Set(ALL_TOOLS.map((tool) => tool.scope))).toEqual(
			new Set(['canon:read', 'canon:propose'])
		);
	});
});
